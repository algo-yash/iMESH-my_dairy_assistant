from decimal import Decimal

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.money import money_str, to_money
from app.core.security import get_current_user
from app.models import Account, BalanceAdjustment, Subscription, Transaction, User
from app.schemas.finance import AccountIn, AccountOut, AccountPatch, AdjustmentIn, AdjustmentOut
from app.services import audit, cashflow, ledger
from app.services.ownership import owned_or_404
from app.services.transaction_queries import query_transactions

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


def account_out(acc: Account) -> dict:
    return {
        "id": acc.id, "name": acc.name, "institution": acc.institution, "account_type": acc.account_type,
        "opening_balance": money_str(acc.opening_balance), "current_balance": money_str(acc.current_balance),
        "currency": acc.currency, "color": acc.color, "account_alias": acc.account_alias,
        "is_archived": acc.is_archived, "created_at": acc.created_at,
    }


def adjustment_out(adj: BalanceAdjustment) -> dict:
    return {
        "id": adj.id, "delta": money_str(adj.delta), "previous_balance": money_str(adj.previous_balance),
        "new_balance": money_str(adj.new_balance), "reason": adj.reason, "created_at": adj.created_at,
    }


@router.get("", response_model=list[AccountOut])
def list_accounts(include_archived: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = select(Account).where(Account.user_id == user.id).order_by(Account.name)
    if not include_archived:
        q = q.where(Account.is_archived.is_(False))
    return [account_out(a) for a in db.scalars(q).all()]


@router.post("", response_model=AccountOut, status_code=201)
def create_account(req: AccountIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    opening = to_money(req.opening_balance)
    acc = Account(
        user_id=user.id, name=req.name.strip(), institution=req.institution, account_type=req.account_type,
        opening_balance=opening, current_balance=opening, currency=req.currency, color=req.color,
        account_alias=req.account_alias,
    )
    db.add(acc)
    db.flush()
    audit.record(db, user.id, "account.create", "account", acc.id, account_type=req.account_type)
    db.commit()
    db.refresh(acc)
    return account_out(acc)


@router.get("/{account_id}")
def account_detail(account_id: str, days: int = 90, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = owned_or_404(db, Account, account_id, user.id, "Account")
    today = date.today()
    start_month = today.replace(day=1)
    income, expenses = cashflow.flows(db, user.id, start_month, today, account_id=acc.id)
    history = ledger.account_balance_history(db, acc, today - timedelta(days=max(7, min(days, 365)) - 1), today)
    recent = query_transactions(db, user.id, account_id=acc.id, page=1, per_page=10)["items"]
    return {
        "account": account_out(acc),
        "month_to_date": {"income": str(income), "expenses": str(expenses)},
        "recent_transactions": recent,
        "balance_trend": [{"date": d.isoformat(), "balance": str(b)} for d, b in history],
    }


@router.patch("/{account_id}", response_model=AccountOut)
def update_account(account_id: str, req: AccountPatch, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = owned_or_404(db, Account, account_id, user.id, "Account")
    for field, value in req.model_dump(exclude_unset=True).items():
        setattr(acc, field, value.strip() if isinstance(value, str) else value)
    audit.record(db, user.id, "account.update", "account", acc.id, fields=sorted(req.model_dump(exclude_unset=True)))
    db.commit()
    db.refresh(acc)
    return account_out(acc)


@router.post("/{account_id}/archive", response_model=AccountOut)
def archive_account(account_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = owned_or_404(db, Account, account_id, user.id, "Account")
    acc.is_archived = True
    audit.record(db, user.id, "account.archive", "account", acc.id)
    db.commit()
    db.refresh(acc)
    return account_out(acc)


@router.delete("/{account_id}", status_code=204)
def delete_account(account_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    acc = owned_or_404(db, Account, account_id, user.id, "Account")
    has_rows = db.scalar(select(func.count()).select_from(Transaction).where(Transaction.account_id == acc.id))
    if has_rows:
        raise HTTPException(status_code=409, detail="This account has transactions. Archive it instead to keep history.")
    if db.scalar(select(func.count()).select_from(Subscription).where(Subscription.account_id == acc.id)):
        raise HTTPException(status_code=409, detail="Remove subscriptions that use this account first")
    audit.record(db, user.id, "account.delete", "account", acc.id)
    db.delete(acc)
    db.commit()
    return Response(status_code=204)


@router.get("/{account_id}/adjustments", response_model=list[AdjustmentOut])
def list_adjustments(account_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    owned_or_404(db, Account, account_id, user.id, "Account")
    rows = db.scalars(select(BalanceAdjustment).where(BalanceAdjustment.account_id == account_id)
                      .order_by(BalanceAdjustment.created_at.desc())).all()
    return [adjustment_out(r) for r in rows]


@router.post("/{account_id}/adjustments", response_model=AdjustmentOut, status_code=201)
def adjust_balance(account_id: str, req: AdjustmentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Manual correction. Stored as a signed delta with before/after balances so every correction is traceable."""
    acc = owned_or_404(db, Account, account_id, user.id, "Account")
    target = to_money(req.new_balance)
    ledger.lock_accounts(db, {acc.id})
    db.refresh(acc)
    ledger.recalc_balances(db, {acc.id})
    previous = Decimal(acc.current_balance)
    delta = to_money(target - previous)
    if delta == 0:
        raise HTTPException(status_code=422, detail="The new balance is the same as the current balance")
    adj = BalanceAdjustment(user_id=user.id, account_id=acc.id, delta=delta, previous_balance=previous,
                            new_balance=target, reason=req.reason.strip())
    db.add(adj)
    db.flush()
    ledger.recalc_balances(db, {acc.id})
    audit.record(db, user.id, "account.balance_adjustment", "account", acc.id,
                 delta=str(delta), previous=str(previous), new=str(target))
    db.commit()
    db.refresh(adj)
    return adjustment_out(adj)
