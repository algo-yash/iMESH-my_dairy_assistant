"""Budget rules.

spent = expenses in the period (filtered by category when the budget has one)
        minus refunds received in the period whose original expense matches the same filter.
spent is floored at zero for display, and utilization_pct = spent / amount * 100.
Transfers are never counted. Alerts are stored once per (budget, period, threshold).
"""
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.money import ZERO, to_money
from app.models import Category, Notification, Transaction
from app.models.records import Budget

PCT = Decimal("0.1")


def budget_spent(db: Session, budget: Budget) -> Decimal:
    expense_q = select(func.coalesce(func.sum(Transaction.amount), 0)).where(
        Transaction.user_id == budget.user_id,
        Transaction.transaction_type == "expense",
        Transaction.date >= budget.period_start,
        Transaction.date <= budget.period_end,
    )
    orig = Transaction.__table__.alias("orig")
    refund_q = (
        select(func.coalesce(func.sum(Transaction.amount), 0))
        .select_from(Transaction)
        .join(orig, Transaction.refund_of_id == orig.c.id)
        .where(
            Transaction.user_id == budget.user_id,
            Transaction.transaction_type == "income",
            Transaction.date >= budget.period_start,
            Transaction.date <= budget.period_end,
        )
    )
    if budget.category_id:
        expense_q = expense_q.where(Transaction.category_id == budget.category_id)
        refund_q = refund_q.where(orig.c.category_id == budget.category_id)
    gross = Decimal(db.scalar(expense_q))
    refunds = Decimal(db.scalar(refund_q))
    return max(to_money(gross - refunds), ZERO)


def utilization(amount: Decimal, spent: Decimal) -> Decimal:
    if amount <= 0:
        return ZERO
    return (spent / amount * 100).quantize(PCT, rounding=ROUND_HALF_UP)


def status_for(pct: Decimal, thresholds: list[int]) -> str:
    if pct >= 100:
        return "exceeded"
    below_cap = [t for t in thresholds if t < 100]
    warn_at = max(below_cap) if below_cap else 85
    return "approaching" if pct >= warn_at else "normal"


def budget_view(db: Session, budget: Budget) -> dict:
    spent = budget_spent(db, budget)
    amount = Decimal(budget.amount)
    pct = utilization(amount, spent)
    category_name = None
    if budget.category_id:
        cat = db.get(Category, budget.category_id)
        category_name = cat.name if cat else None
    return {
        "id": budget.id,
        "name": budget.name,
        "category_id": budget.category_id,
        "category_name": category_name,
        "amount": str(to_money(amount)),
        "spent": str(spent),
        "remaining": str(to_money(amount - spent)),
        "utilization_pct": str(pct),
        "status": status_for(pct, budget.alert_thresholds),
        "period_start": budget.period_start,
        "period_end": budget.period_end,
        "alert_thresholds": budget.alert_thresholds,
    }


def evaluate_alerts(db: Session, user_id: str, on_date: date) -> None:
    budgets = db.scalars(
        select(Budget).where(Budget.user_id == user_id, Budget.period_start <= on_date, Budget.period_end >= on_date)
    ).all()
    for budget in budgets:
        pct = utilization(Decimal(budget.amount), budget_spent(db, budget))
        for threshold in budget.alert_thresholds:
            if pct < threshold:
                continue
            key = f"budget:{budget.id}:{budget.period_start.isoformat()}:{threshold}"
            if db.scalar(select(Notification.id).where(Notification.user_id == user_id, Notification.dedupe_key == key)):
                continue
            severity = "danger" if threshold >= 100 else "warning"
            try:
                with db.begin_nested():
                    db.add(Notification(
                        user_id=user_id,
                        kind="budget_threshold",
                        severity=severity,
                        title=f"{budget.name} reached {threshold}%",
                        body=f"Spending is {pct}% of the {budget.amount} budget for this period.",
                        dedupe_key=key,
                    ))
            except IntegrityError:
                continue
    db.commit()
