"""Shared income/expense aggregation.

income          = income rows that are not refunds
expenses (net) = expense rows minus refund rows received in the same window
transfers are excluded everywhere.
"""
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.money import ZERO, to_money
from app.models import Transaction


def flows(db: Session, user_id: str, start: date, end: date, account_id: str | None = None) -> tuple[Decimal, Decimal]:
    q = (
        select(
            Transaction.transaction_type,
            Transaction.refund_of_id.is_not(None).label("is_refund"),
            func.coalesce(func.sum(Transaction.amount), 0),
        )
        .where(
            Transaction.user_id == user_id,
            Transaction.transaction_type.in_(["income", "expense"]),
            Transaction.date >= start,
            Transaction.date <= end,
        )
        .group_by(Transaction.transaction_type, Transaction.refund_of_id.is_not(None))
    )
    if account_id:
        q = q.where(Transaction.account_id == account_id)
    rows = db.execute(q).all()
    income = ZERO
    expense_gross = ZERO
    refunds = ZERO
    for tx_type, is_refund, total in rows:
        total = Decimal(total)
        if tx_type == "income" and not is_refund:
            income += total
        elif tx_type == "income" and is_refund:
            refunds += total
        else:
            expense_gross += total
    return to_money(income), to_money(expense_gross - refunds)


def savings_rate(income: Decimal, expenses: Decimal) -> str | None:
    """Returns None (not a number) for zero-income periods so callers can show 'not applicable'."""
    if income <= 0:
        return None
    return str(((income - expenses) / income * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def daily_series(db: Session, user_id: str, start: date, end: date) -> dict[date, tuple[Decimal, Decimal]]:
    rows = db.execute(
        select(
            Transaction.date,
            Transaction.transaction_type,
            Transaction.refund_of_id.is_not(None),
            func.coalesce(func.sum(Transaction.amount), 0),
        )
        .where(
            Transaction.user_id == user_id,
            Transaction.transaction_type.in_(["income", "expense"]),
            Transaction.date >= start,
            Transaction.date <= end,
        )
        .group_by(Transaction.date, Transaction.transaction_type, Transaction.refund_of_id.is_not(None))
    ).all()
    out: dict[date, list[Decimal]] = {}
    day = start
    while day <= end:
        out[day] = [ZERO, ZERO]
        day += timedelta(days=1)
    for d, tx_type, is_refund, total in rows:
        bucket = out[d]
        total = Decimal(total)
        if tx_type == "income" and not is_refund:
            bucket[0] += total
        elif tx_type == "expense":
            bucket[1] += total
        else:
            bucket[1] -= total
    return {d: (to_money(v[0]), to_money(v[1])) for d, v in out.items()}


