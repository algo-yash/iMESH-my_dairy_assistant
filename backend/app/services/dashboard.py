from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.money import ZERO, money_str, to_money
from app.models import Account, Category, FinancialGoal, Investment, Subscription, Transaction
from app.models.records import Budget
from app.models.account import LIQUID_TYPES
from app.services import cashflow
from app.services.budgets import budget_view
from app.services.dates import add_months, month_bounds
from app.services.goals import goal_view
from app.services.subscriptions import monthly_equivalent
from app.services.transaction_queries import query_transactions


def _account_totals(db: Session, user_id: str) -> dict:
    accounts = db.scalars(
        select(Account).where(Account.user_id == user_id, Account.is_archived.is_(False)).order_by(Account.name)
    ).all()
    assets = ZERO
    liabilities = ZERO
    liquid = ZERO
    for acc in accounts:
        bal = Decimal(acc.current_balance)
        if bal >= 0:
            assets += bal
        else:
            liabilities += -bal
        if acc.account_type in LIQUID_TYPES:
            liquid += bal
    return {"accounts": accounts, "assets": to_money(assets), "liabilities": to_money(liabilities), "liquid": to_money(liquid)}


def _investment_value(db: Session, user_id: str) -> tuple[Decimal, list[dict]]:
    holdings = db.scalars(select(Investment).where(Investment.user_id == user_id)).all()
    total = ZERO
    by_class: dict[str, Decimal] = {}
    for inv in holdings:
        value = to_money(Decimal(inv.quantity) * Decimal(inv.current_price))
        total += value
        by_class[inv.asset_class] = by_class.get(inv.asset_class, ZERO) + value
    total = to_money(total)
    allocation = [
        {"asset_class": k, "value": str(to_money(v)), "percentage": float(round(v / total * 100, 1)) if total else 0.0}
        for k, v in sorted(by_class.items(), key=lambda kv: -kv[1])
    ]
    return total, allocation


def _category_spend(db: Session, user_id: str, start: date, end: date) -> list[dict]:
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
    totals: dict[str | None, Decimal] = {}
    for cat_id, amt in expense_rows:
        totals[cat_id] = totals.get(cat_id, ZERO) + Decimal(amt)
    for cat_id, amt in refund_rows:
        totals[cat_id] = totals.get(cat_id, ZERO) - Decimal(amt)
    names = dict(db.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all())
    grand = sum((max(v, ZERO) for v in totals.values()), ZERO)
    rows = []
    for cat_id, amt in sorted(totals.items(), key=lambda kv: -kv[1]):
        if amt <= 0:
            continue
        rows.append({
            "category_id": cat_id,
            "category": names.get(cat_id, "Uncategorised") if cat_id else "Uncategorised",
            "amount": str(to_money(amt)),
            "percentage": float(round(amt / grand * 100, 1)) if grand else 0.0,
        })
    return rows


def _cash_flow(db: Session, user_id: str, days: int, today: date) -> list[dict]:
    start = today - timedelta(days=days - 1)
    if days <= 90:
        series = cashflow.daily_series(db, user_id, start, today)
        return [
            {"date": d.strftime("%d %b"), "income": str(i), "expenses": str(e), "net": str(to_money(i - e))}
            for d, (i, e) in series.items()
        ]
    buckets: dict[str, list[Decimal]] = {}
    cursor = date(start.year, start.month, 1)
    while cursor <= today:
        buckets[cursor.strftime("%Y-%m")] = [ZERO, ZERO]
        cursor = add_months(cursor, 1)
    for d, (i, e) in cashflow.daily_series(db, user_id, start, today).items():
        key = d.strftime("%Y-%m")
        buckets[key][0] += i
        buckets[key][1] += e
    return [
        {"date": date.fromisoformat(k + "-01").strftime("%b %y"), "income": str(to_money(v[0])),
         "expenses": str(to_money(v[1])), "net": str(to_money(v[0] - v[1]))}
        for k, v in buckets.items()
    ]


def build_dashboard(db: Session, user, days: int) -> dict:
    today = date.today()
    m_start, m_end = month_bounds(today)
    totals = _account_totals(db, user.id)
    investments_value, allocation = _investment_value(db, user.id)
    income, expenses = cashflow.flows(db, user.id, m_start, m_end)

    prev_end = m_start - timedelta(days=1)
    prev_start, _ = month_bounds(prev_end)
    trailing_start = add_months(m_start, -3)
    _, trailing_expenses_total = cashflow.flows(db, user.id, trailing_start, prev_end)
    avg_monthly_expenses = to_money(trailing_expenses_total / 3) if trailing_expenses_total else ZERO

    budgets = db.scalars(
        select(Budget).where(
            Budget.user_id == user.id, Budget.period_start <= today, Budget.period_end >= today
        ).order_by(Budget.name)
    ).all()
    budget_rows = [budget_view(db, b) for b in budgets]

    upcoming = db.scalars(
        select(Subscription).where(
            Subscription.user_id == user.id, Subscription.status == "active",
            Subscription.next_payment_date <= today + timedelta(days=30),
        ).order_by(Subscription.next_payment_date).limit(5)
    ).all()
    subs_monthly = sum(
        (monthly_equivalent(Decimal(s.amount), s.frequency) for s in db.scalars(
            select(Subscription).where(Subscription.user_id == user.id, Subscription.status == "active")
        ).all()), ZERO,
    )

    goals = db.scalars(select(FinancialGoal).where(FinancialGoal.user_id == user.id).order_by(FinancialGoal.target_date)).all()

    on_track = [b for b in budget_rows if b["status"] != "exceeded"]
    health = {
        "savings_rate": cashflow.savings_rate(income, expenses),
        "emergency_fund_months": str((totals["liquid"] / avg_monthly_expenses).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        if avg_monthly_expenses > 0 else None,
        "budgets_on_track_pct": str((Decimal(len(on_track)) / Decimal(len(budget_rows)) * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        if budget_rows else None,
        "subscription_load_pct": str((to_money(subs_monthly) / income * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        if income > 0 else None,
        "definitions": {
            "savings_rate": "(income - net expenses) / income x 100, current calendar month. Null when income is zero.",
            "emergency_fund_months": "liquid account balances / average net monthly expenses over the previous 3 months.",
            "budgets_on_track_pct": "share of active budgets that have not exceeded 100% of their amount.",
            "subscription_load_pct": "active subscriptions normalised to a monthly amount / this month's income.",
        },
    }

    return {
        "net_worth": money_str(totals["assets"] + investments_value - totals["liabilities"]),
        "total_assets": money_str(totals["assets"] + investments_value),
        "total_liabilities": money_str(totals["liabilities"]),
        "total_balance": money_str(totals["liquid"]),
        "monthly_income": str(income),
        "monthly_expenses": str(expenses),
        "savings_rate": health["savings_rate"],
        "month": m_start.strftime("%b %Y"),
        "cash_flow": _cash_flow(db, user.id, days, today),
        "spending_by_category": _category_spend(db, user.id, m_start, m_end),
        "recent_transactions": query_transactions(db, user.id, page=1, per_page=5)["items"],
        "account_balances": [
            {"id": a.id, "name": a.name, "account_type": a.account_type, "current_balance": money_str(a.current_balance),
             "color": a.color, "currency": a.currency}
            for a in totals["accounts"]
        ],
        "budget_utilization": budget_rows,
        "upcoming_bills": [
            {"id": s.id, "name": s.name, "amount": money_str(s.amount), "next_payment_date": s.next_payment_date,
             "frequency": s.frequency}
            for s in upcoming
        ],
        "goal_progress": [goal_view(db, g) for g in goals[:6]],
        "investment_allocation": allocation,
        "investment_value": str(investments_value),
        "subscriptions_monthly_total": str(to_money(subs_monthly)),
        "health": health,
    }
