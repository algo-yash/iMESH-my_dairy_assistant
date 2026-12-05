"""Ledger rules for accounts, transactions, transfers and refunds.

Balances are never edited directly by request handlers. Every mutation locks the affected account rows,
applies the change, then recomputes each affected account from the ledger:
    current_balance = opening_balance + sum(signed transactions) + sum(balance adjustments)
Edits and deletes therefore cannot leave stale balances behind.
"""
import uuid
from datetime import date
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.money import positive_money, to_money
from app.models import Account, BalanceAdjustment, SubscriptionPayment, Transaction
from app.services import audit
from app.services.ownership import owned_account, owned_category, owned_transaction

SIGNED_AMOUNT = case(
    (Transaction.transaction_type == "income", Transaction.amount),
    (Transaction.transaction_type == "expense", -Transaction.amount),
    (Transaction.transfer_direction == "in", Transaction.amount),
    (Transaction.transfer_direction == "out", -Transaction.amount),
    else_=Decimal("0"),
)


def lock_accounts(db: Session, account_ids: set[str]) -> list[Account]:
    if not account_ids:
        return []
    return list(
        db.scalars(select(Account).where(Account.id.in_(sorted(account_ids))).order_by(Account.id).with_for_update())
    )


def recalc_balances(db: Session, account_ids: set[str]) -> None:
    db.flush()
    for account_id in account_ids:
        acc = db.get(Account, account_id)
        if acc is None:
            continue
        tx_total = db.scalar(select(func.coalesce(func.sum(SIGNED_AMOUNT), 0)).where(Transaction.account_id == account_id))
        adj_total = db.scalar(
            select(func.coalesce(func.sum(BalanceAdjustment.delta), 0)).where(BalanceAdjustment.account_id == account_id)
        )
        acc.current_balance = to_money(Decimal(acc.opening_balance) + Decimal(tx_total) + Decimal(adj_total))


def refunded_total(db: Session, expense_id: str, exclude_id: str | None = None) -> Decimal:
    q = select(func.coalesce(func.sum(Transaction.amount), 0)).where(Transaction.refund_of_id == expense_id)
    if exclude_id:
        q = q.where(Transaction.id != exclude_id)
    return Decimal(db.scalar(q))


def _check_refund(db: Session, user_id: str, refund_of_id: str, amount: Decimal, exclude_id: str | None = None) -> Transaction:
    original = owned_transaction(db, user_id, refund_of_id)
    db.execute(select(Transaction.id).where(Transaction.id == original.id).with_for_update())
    if original.transaction_type != "expense":
        raise HTTPException(status_code=422, detail="Only expenses can be refunded")
    if refunded_total(db, original.id, exclude_id) + amount > original.amount:
        raise HTTPException(status_code=422, detail="Refunds cannot exceed the original expense amount")
    return original


def _apply_category(db: Session, user_id: str, tx_type: str, category_id: str | None) -> str | None:
    if tx_type == "transfer":
        if category_id is not None:
            raise HTTPException(status_code=422, detail="Transfers cannot have a category")
        return None
    if category_id is None:
        return None
    return owned_category(db, user_id, category_id, tx_type).id


def insert_transaction(db: Session, user, data, idempotency_key: str | None = None) -> Transaction:
    """Stages a ledger row and recalculates balances. The caller owns the commit."""
    if idempotency_key:
        existing = db.scalar(
            select(Transaction).where(Transaction.user_id == user.id, Transaction.idempotency_key == idempotency_key)
        )
        if existing is not None:
            return existing

    amount = positive_money(data.amount)
    touched: set[str] = set()

    if data.transaction_type == "transfer":
        if not data.to_account_id or data.to_account_id == data.account_id:
            raise HTTPException(status_code=422, detail="A transfer needs two different accounts")
        src = owned_account(db, user.id, data.account_id)
        dst = owned_account(db, user.id, data.to_account_id)
        if src.currency != dst.currency:
            raise HTTPException(status_code=422, detail="Transfers require accounts in the same currency")
        lock_accounts(db, {src.id, dst.id})
        pair_id = str(uuid.uuid4())
        common = dict(user_id=user.id, amount=amount, transaction_type="transfer", date=data.date,
                      description=data.description, merchant=data.merchant, notes=data.notes,
                      tags=data.tags, transfer_pair_id=pair_id)
        outgoing = Transaction(account_id=src.id, transfer_direction="out", **common)
        incoming = Transaction(account_id=dst.id, transfer_direction="in", **common)
        db.add_all([outgoing, incoming])
        touched = {src.id, dst.id}
        primary = outgoing
    else:
        acc = owned_account(db, user.id, data.account_id)
        lock_accounts(db, {acc.id})
        category_id = _apply_category(db, user.id, data.transaction_type, data.category_id)
        if data.refund_of_id:
            if data.transaction_type != "income":
                raise HTTPException(status_code=422, detail="A refund must be recorded as income")
            original = _check_refund(db, user.id, data.refund_of_id, amount)
            category_id = original.category_id
        primary = Transaction(
            user_id=user.id, account_id=acc.id, category_id=category_id, amount=amount,
            transaction_type=data.transaction_type, refund_of_id=data.refund_of_id, date=data.date,
            description=data.description, merchant=data.merchant, notes=data.notes, tags=data.tags,
            idempotency_key=idempotency_key,
        )
        db.add(primary)
        touched = {acc.id}

    db.flush()
    recalc_balances(db, touched)
    audit.record(db, user.id, "transaction.create", "transaction", primary.id,
                 amount=str(amount), type=data.transaction_type)
    return primary


def create_transaction(db: Session, user, data, idempotency_key: str | None = None) -> Transaction:
    try:
        primary = insert_transaction(db, user, data, idempotency_key)
        db.commit()
    except IntegrityError:
        db.rollback()
        if idempotency_key:
            existing = db.scalar(
                select(Transaction).where(Transaction.user_id == user.id, Transaction.idempotency_key == idempotency_key)
            )
            if existing is not None:
                return existing
        raise HTTPException(status_code=409, detail="Duplicate transaction")
    db.refresh(primary)
    from app.services.budgets import evaluate_alerts

    evaluate_alerts(db, user.id, data.date)
    db.commit()
    return primary


def _legs(db: Session, tx: Transaction) -> list[Transaction]:
    if tx.transfer_pair_id is None:
        return [tx]
    return list(db.scalars(select(Transaction).where(Transaction.transfer_pair_id == tx.transfer_pair_id)))


def update_transaction(db: Session, user, tx_id: str, patch: dict) -> Transaction:
    tx = owned_transaction(db, user.id, tx_id)
    legs = _legs(db, tx)
    old_accounts = {leg.account_id for leg in legs}

    if "amount" in patch and patch["amount"] is not None:
        new_amount = positive_money(patch["amount"])
    else:
        new_amount = Decimal(tx.amount)
    lock_accounts(db, old_accounts)

    if tx.transfer_pair_id:
        out_leg = next(leg for leg in legs if leg.transfer_direction == "out")
        in_leg = next(leg for leg in legs if leg.transfer_direction == "in")
        src_id = patch.get("account_id") or out_leg.account_id
        dst_id = patch.get("to_account_id") or in_leg.account_id
        if src_id == dst_id:
            raise HTTPException(status_code=422, detail="A transfer needs two different accounts")
        src = owned_account(db, user.id, src_id)
        dst = owned_account(db, user.id, dst_id)
        if src.currency != dst.currency:
            raise HTTPException(status_code=422, detail="Transfers require accounts in the same currency")
        lock_accounts(db, {src.id, dst.id})
        out_leg.account_id, in_leg.account_id = src.id, dst.id
        shared = {k: v for k, v in patch.items() if k in {"date", "description", "merchant", "notes", "tags"}}
        for leg in legs:
            leg.amount = new_amount
            for k, v in shared.items():
                setattr(leg, k, v)
        new_accounts = {src.id, dst.id}
    else:
        new_account_id = patch.get("account_id") or tx.account_id
        acc = owned_account(db, user.id, new_account_id)
        lock_accounts(db, {acc.id})
        if tx.refund_of_id:
            _check_refund(db, user.id, tx.refund_of_id, new_amount, exclude_id=tx.id)
            if "category_id" in patch:
                raise HTTPException(status_code=422, detail="A refund takes the category of its original expense")
        if "category_id" in patch:
            tx.category_id = _apply_category(db, user.id, tx.transaction_type, patch["category_id"])
        if tx.transaction_type == "expense" and not tx.refund_of_id and new_amount < refunded_total(db, tx.id):
            raise HTTPException(status_code=422, detail="Amount cannot be less than the refunds already recorded")
        tx.account_id = acc.id
        tx.amount = new_amount
        for k in ("date", "description", "merchant", "notes", "tags"):
            if k in patch:
                setattr(tx, k, patch[k])
        new_accounts = {acc.id}

    db.flush()
    recalc_balances(db, old_accounts | new_accounts)
    audit.record(db, user.id, "transaction.update", "transaction", tx.id, fields=sorted(patch.keys()))
    db.commit()
    db.refresh(tx)
    from app.services.budgets import evaluate_alerts
    evaluate_alerts(db, user.id, tx.date)
    db.commit()
    return tx


def delete_transaction(db: Session, user, tx_id: str) -> None:
    tx = owned_transaction(db, user.id, tx_id)
    legs = _legs(db, tx)
    accounts = {leg.account_id for leg in legs}
    lock_accounts(db, accounts)
    if db.scalar(select(func.count()).select_from(Transaction).where(Transaction.refund_of_id == tx.id)):
        raise HTTPException(status_code=409, detail="Delete this expense's refunds first")
    if db.scalar(select(func.count()).select_from(SubscriptionPayment).where(SubscriptionPayment.transaction_id == tx.id)):
        raise HTTPException(status_code=409, detail="This is a recorded subscription payment and is kept for billing history")
    for leg in legs:
        db.delete(leg)
    db.flush()
    recalc_balances(db, accounts)
    audit.record(db, user.id, "transaction.delete", "transaction", tx.id, legs=len(legs))
    db.commit()


def duplicate_transaction(db: Session, user, tx_id: str) -> Transaction:
    from app.schemas.finance import TransactionIn

    tx = owned_transaction(db, user.id, tx_id)
    if tx.refund_of_id:
        raise HTTPException(status_code=422, detail="Refunds cannot be duplicated")
    if tx.transfer_pair_id:
        out_leg = next(leg for leg in _legs(db, tx) if leg.transfer_direction == "out")
        in_leg = next(leg for leg in _legs(db, tx) if leg.transfer_direction == "in")
        data = TransactionIn(
            amount=str(tx.amount), transaction_type="transfer", account_id=out_leg.account_id,
            to_account_id=in_leg.account_id, date=date.today(), description=tx.description,
            merchant=tx.merchant, notes=tx.notes, tags=tx.tags or [],
        )
    else:
        data = TransactionIn(
            amount=str(tx.amount), transaction_type=tx.transaction_type, account_id=tx.account_id,
            category_id=tx.category_id, date=date.today(), description=tx.description,
            merchant=tx.merchant, notes=tx.notes, tags=tx.tags or [],
        )
    return create_transaction(db, user, data)


def account_balance_history(db: Session, account: Account, start: date, end: date) -> list[tuple[date, Decimal]]:
    """Daily end-of-day balances rebuilt from the ledger. Adjustments are dated by when they were recorded."""
    tx_rows = db.execute(
        select(Transaction.date, func.sum(SIGNED_AMOUNT))
        .where(Transaction.account_id == account.id, Transaction.date <= end)
        .group_by(Transaction.date)
    ).all()
    adj_rows = db.execute(
        select(func.date(BalanceAdjustment.created_at), func.sum(BalanceAdjustment.delta))
        .where(BalanceAdjustment.account_id == account.id, func.date(BalanceAdjustment.created_at) <= end)
        .group_by(func.date(BalanceAdjustment.created_at))
    ).all()
    deltas: dict[date, Decimal] = {}
    for d, total in tx_rows:
        deltas[d] = deltas.get(d, Decimal("0")) + Decimal(total)
    for d, total in adj_rows:
        deltas[d] = deltas.get(d, Decimal("0")) + Decimal(total)

    running = Decimal(account.opening_balance) + sum(
        (v for d, v in deltas.items() if d < start), Decimal("0")
    )
    points: list[tuple[date, Decimal]] = []
    day = start
    while day <= end:
        running += deltas.get(day, Decimal("0"))
        points.append((day, to_money(running)))
        day = date.fromordinal(day.toordinal() + 1)
    return points
