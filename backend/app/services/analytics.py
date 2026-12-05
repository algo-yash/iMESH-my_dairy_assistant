from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.money import ZERO, to_money
from app.models import Account, BalanceAdjustment, Category, Transaction
from app.services import cashflow
from app.services.dates import add_months, month_bounds
from app.services.ledger import SIGNED_AMOUNT


def _month_starts(today: date, months: int) -> list[date]:
    first = month_bounds(today)[0]
    return [add_months(first, -i) for i in range(months - 1, -1, -1)]


def monthly_series(db: Session, user_id: str, months: int) -> list[dict]:
    today = date.today()
    rows = []
    prev_rate = None
    for start in _month_starts(today, months):
        end = month_bounds(start)[1]
        income, expenses = cashflow.flows(db, user_id, start, end)
        rate = cashflow.savings_rate(income, expenses)
        rows.append({
            "month": start.strftime("%b %y"),
            "month_start": start.isoformat(),
            "income": str(income),
            "expenses": str(expenses),
            "net": str(to_money(income - expenses)),
            "savings_rate": rate,
            "savings_rate_change": (
                str((Decimal(rate) - Decimal(prev_rate)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
                if rate is not None and prev_rate is not None else None
            ),
        })
        prev_rate = rate
    return rows


def category_spending(db: Session, user_id: str, start: date, end: date) -> list[dict]:
    expense_rows = db.execute(
        select(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .where(Transaction.user_id == user_id, Transaction.transaction_type == "expense",
               Transaction.date >= start, Transaction.date <= end)
        .group_by(Transaction.category_id)
    ).all()
    refund_rows = db.execute(
        select(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .where(Transaction.user_id == user_id, Transaction.transaction_type == "income",
               Transaction.refund_of_id.is_not(None), Transaction.date >= start, Transaction.date <= end)
        .group_by(Transaction.category_id)
    ).all()
    totals: dict = {}
    for cat_id, amt in expense_rows:
        totals[cat_id] = totals.get(cat_id, ZERO) + Decimal(amt)
    for cat_id, amt in refund_rows:
        totals[cat_id] = totals.get(cat_id, ZERO) - Decimal(amt)
    names = dict(db.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all())
    grand = sum((v for v in totals.values() if v > 0), ZERO)
    return [
        {
            "category_id": cat_id,
            "category": names.get(cat_id, "Uncategorised") if cat_id else "Uncategorised",
            "amount": str(to_money(amt)),
            "percentage": float(round(amt / grand * 100, 1)) if grand else 0.0,
        }
        for cat_id, amt in sorted(totals.items(), key=lambda kv: -kv[1]) if amt > 0
    ]


def month_over_month(db: Session, user_id: str, today: date) -> list[dict]:
    cur_start, cur_end = month_bounds(today)
    prev_end = cur_start - timedelta(days=1)
    prev_start, _ = month_bounds(prev_end)
    current = {r["category_id"]: Decimal(r["amount"]) for r in category_spending(db, user_id, cur_start, cur_end)}
    previous = {r["category_id"]: Decimal(r["amount"]) for r in category_spending(db, user_id, prev_start, prev_end)}
    names = dict(db.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all())
    rows = []
    for cat_id in sorted(set(current) | set(previous), key=lambda c: -(current.get(c, ZERO))):
        cur, prev = current.get(cat_id, ZERO), previous.get(cat_id, ZERO)
        change = str(((cur - prev) / prev * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)) if prev > 0 else None
        rows.append({
            "category_id": cat_id,
            "category": names.get(cat_id, "Uncategorised") if cat_id else "Uncategorised",
            "current": str(to_money(cur)),
            "previous": str(to_money(prev)),
            "change_pct": change,
        })
    return rows


def balances_as_of(db: Session, user_id: str, day: date) -> Decimal:
    """Sum of non-archived account balances at the end of `day`, rebuilt from the ledger."""
    accounts = db.scalars(select(Account).where(Account.user_id == user_id, Account.is_archived.is_(False))).all()
    if not accounts:
        return ZERO
    ids = [a.id for a in accounts]
    tx_total = db.scalar(select(func.coalesce(func.sum(SIGNED_AMOUNT), 0))
                         .where(Transaction.account_id.in_(ids), Transaction.date <= day))
    adj_total = db.scalar(select(func.coalesce(func.sum(BalanceAdjustment.delta), 0))
                          .where(BalanceAdjustment.account_id.in_(ids), func.date(BalanceAdjustment.created_at) <= day))
    opening = sum((Decimal(a.opening_balance) for a in accounts), ZERO)
    return to_money(opening + Decimal(tx_total) + Decimal(adj_total))


def net_worth_trend(db: Session, user_id: str, months: int) -> list[dict]:
    """Account-balance net worth at each month end. Investments are excluded because no price history exists yet."""
    today = date.today()
    out = []
    for start in _month_starts(today, months):
        end = month_bounds(start)[1]
        out.append({"month": start.strftime("%b %y"), "value": str(balances_as_of(db, user_id, min(end, today)))})
    return out
