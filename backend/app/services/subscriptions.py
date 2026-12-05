from datetime import date
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.money import money_str, to_money
from app.models import Category, Subscription, SubscriptionPayment
from app.models.subscription import FREQUENCIES
from app.services import ledger
from app.services.dates import add_months
from app.services.ownership import owned_account, owned_or_404

PER_MONTH = {
    "weekly": Decimal("52") / Decimal("12"),
    "monthly": Decimal("1"),
    "quarterly": Decimal("1") / Decimal("3"),
    "half_yearly": Decimal("1") / Decimal("6"),
    "annually": Decimal("1") / Decimal("12"),
}
assert set(PER_MONTH) == set(FREQUENCIES)


def monthly_equivalent(amount: Decimal, frequency: str) -> Decimal:
    return to_money(Decimal(amount) * PER_MONTH[frequency])


def advance(due: date, frequency: str) -> date:
    if frequency == "weekly":
        from datetime import timedelta
        return due + timedelta(days=7)
    months = {"monthly": 1, "quarterly": 3, "half_yearly": 6, "annually": 12}[frequency]
    return add_months(due, months)


def subscription_view(db: Session, sub: Subscription) -> dict:
    from app.models import Account

    account = db.get(Account, sub.account_id)
    category = db.get(Category, sub.category_id) if sub.category_id else None
    monthly = monthly_equivalent(sub.amount, sub.frequency)
    return {
        "id": sub.id,
        "name": sub.name,
        "amount": money_str(sub.amount),
        "frequency": sub.frequency,
        "next_payment_date": sub.next_payment_date,
        "category_id": sub.category_id,
        "category_name": category.name if category else None,
        "account_id": sub.account_id,
        "account_name": account.name if account else "",
        "status": sub.status,
        "monthly_equivalent": str(monthly),
        "annual_equivalent": str(to_money(monthly * 12)),
        "created_at": sub.created_at,
    }


def _subscriptions_category(db: Session, user_id: str) -> str | None:
    cat = db.scalar(select(Category).where(Category.user_id == user_id, Category.type == "expense", Category.name == "Subscriptions"))
    return cat.id if cat else None


def mark_paid(db: Session, user, sub_id: str, due_date: date):
    """Records the ledger expense for the billing cycle `due_date`, which must be the subscription's current
    cycle. Once a cycle is paid the due date moves forward, so repeating the request (a double click, a retry)
    gets a 409 instead of billing the next cycle. The unique (subscription, due_date) row is the final guard."""
    from app.schemas.finance import TransactionIn

    sub = owned_or_404(db, Subscription, sub_id, user.id, "Subscription")
    db.execute(select(Subscription.id).where(Subscription.id == sub.id).with_for_update())
    db.refresh(sub)
    if sub.status != "active":
        raise HTTPException(status_code=422, detail="Only active subscriptions can be paid")
    owned_account(db, user.id, sub.account_id)

    if due_date != sub.next_payment_date:
        raise HTTPException(status_code=409, detail="This billing cycle is already recorded. Refresh and try again.")
    due = sub.next_payment_date
    category_id = sub.category_id or _subscriptions_category(db, user.id)
    data = TransactionIn(
        amount=str(sub.amount), transaction_type="expense", account_id=sub.account_id,
        category_id=category_id, date=due, description=sub.name, notes=f"Subscription billing for {due.isoformat()}",
        tags=["subscription"],
    )
    try:
        with db.begin_nested():
            tx = ledger.insert_transaction(db, user, data)
            db.add(SubscriptionPayment(user_id=user.id, subscription_id=sub.id, due_date=due, transaction_id=tx.id))
            sub.next_payment_date = advance(due, sub.frequency)
            db.flush()
    except Exception as exc:
        from sqlalchemy.exc import IntegrityError

        if isinstance(exc, IntegrityError):
            db.rollback()
            raise HTTPException(status_code=409, detail="This billing cycle is already recorded")
        raise
    db.commit()
    db.refresh(sub)
    return sub, tx
