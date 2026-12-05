"""Budgets, savings rate, goals, investments, subscriptions and decimal arithmetic."""
from datetime import date, timedelta
from decimal import Decimal

from app.core.money import to_money
from app.services.dates import add_months
from app.services.goals import months_until


def _month_budget(user, amount="1000", category=None, thresholds=None):
    today = date.today()
    start = today.replace(day=1)
    nxt = add_months(start, 1)
    body = {"name": "Food budget", "amount": amount, "period_start": start.isoformat(),
            "period_end": (nxt - timedelta(days=1)).isoformat()}
    if category:
        body["category_id"] = category
    if thresholds:
        body["alert_thresholds"] = thresholds
    r = user.post("/api/budgets", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_budget_utilization_and_status(user):
    acc = user.account("Main", opening="10000")
    food = user.category("Food")
    budget = _month_budget(user, amount="1000", category=food)
    user.tx(account_id=acc["id"], transaction_type="expense", amount="700", category_id=food)
    view = next(b for b in user.get("/api/budgets").json() if b["id"] == budget["id"])
    assert view["spent"] == "700.00" and view["remaining"] == "300.00" and view["utilization_pct"] == "70.0"
    assert view["status"] == "normal"
    user.tx(account_id=acc["id"], transaction_type="expense", amount="160", category_id=food)
    view = next(b for b in user.get("/api/budgets").json() if b["id"] == budget["id"])
    assert view["utilization_pct"] == "86.0" and view["status"] == "approaching"
    user.tx(account_id=acc["id"], transaction_type="expense", amount="200", category_id=food)
    view = next(b for b in user.get("/api/budgets").json() if b["id"] == budget["id"])
    assert view["utilization_pct"] == "106.0" and view["status"] == "exceeded"


def test_budget_excludes_transfers_and_other_categories(user):
    acc = user.account("Main", opening="10000")
    other = user.account("Other", opening="0")
    food = user.category("Food")
    budget = _month_budget(user, amount="500", category=food)
    user.tx(account_id=acc["id"], transaction_type="expense", amount="100", category_id=user.category("Travel"))
    user.tx(account_id=acc["id"], transaction_type="transfer", amount="300", to_account_id=other["id"])
    view = next(b for b in user.get("/api/budgets").json() if b["id"] == budget["id"])
    assert view["spent"] == "0.00"


def test_budget_subtracts_refunds_in_period(user):
    acc = user.account("Main", opening="10000")
    food = user.category("Food")
    budget = _month_budget(user, amount="500", category=food)
    expense = user.tx(account_id=acc["id"], transaction_type="expense", amount="200", category_id=food)
    user.tx(account_id=acc["id"], transaction_type="income", amount="50", refund_of_id=expense["id"], description="R")
    view = next(b for b in user.get("/api/budgets").json() if b["id"] == budget["id"])
    assert view["spent"] == "150.00"


def test_budget_alerts_fire_once_per_threshold(user):
    acc = user.account("Main", opening="10000")
    food = user.category("Food")
    _month_budget(user, amount="100", category=food)
    user.tx(account_id=acc["id"], transaction_type="expense", amount="72", category_id=food)
    user.tx(account_id=acc["id"], transaction_type="expense", amount="15", category_id=food)
    user.tx(account_id=acc["id"], transaction_type="expense", amount="20", category_id=food)
    titles = [n["title"] for n in user.get("/api/notifications").json()["items"]]
    assert sorted(titles) == sorted(["Food budget reached 70%", "Food budget reached 85%", "Food budget reached 100%"])


def test_custom_thresholds_are_respected(user):
    acc = user.account("Main", opening="10000")
    food = user.category("Food")
    _month_budget(user, amount="100", category=food, thresholds=[50, 100])
    user.tx(account_id=acc["id"], transaction_type="expense", amount="55", category_id=food)
    titles = [n["title"] for n in user.get("/api/notifications").json()["items"]]
    assert titles == ["Food budget reached 50%"]


def test_savings_rate_is_null_for_zero_income(user):
    acc = user.account("Main", opening="1000")
    user.tx(account_id=acc["id"], transaction_type="expense", amount="400", category_id=user.category("Food"))
    dash = user.get("/api/dashboard?days=30").json()
    assert dash["savings_rate"] is None
    assert dash["health"]["savings_rate"] is None


def test_savings_rate_matches_formula(user):
    acc = user.account("Main", opening="0")
    user.tx(account_id=acc["id"], transaction_type="income", amount="85000", category_id=user.category("Salary", "income"))
    user.tx(account_id=acc["id"], transaction_type="expense", amount="42500", category_id=user.category("Rent"))
    dash = user.get("/api/dashboard?days=30").json()
    assert dash["savings_rate"] == "50.0"
    assert dash["monthly_income"] == "85000.00" and dash["monthly_expenses"] == "42500.00"


def test_investment_pnl_is_exact(user):
    body = {"asset_name": "Infy", "ticker": "INFY", "asset_class": "Indian Equities", "quantity": "10.5",
            "avg_purchase_price": "1500.25", "current_price": "1732.10", "purchase_date": "2025-01-10"}
    r = user.post("/api/investments", json=body)
    assert r.status_code == 201, r.text
    inv = r.json()
    assert inv["invested_value"] == "15752.63"
    assert inv["current_value"] == "18187.05"
    assert inv["unrealized_pnl"] == "2434.42"
    assert inv["pnl_percentage"] == "15.45"


def test_investment_prices_are_manual_and_labelled(user):
    body = {"asset_name": "Gold", "asset_class": "Gold", "quantity": "2", "avg_purchase_price": "6000",
            "current_price": "6000", "purchase_date": "2025-01-10"}
    user.post("/api/investments", json=body)
    summary = user.get("/api/investments").json()
    assert summary["holdings"][0]["price_source"] == "manual"
    refresh = user.post("/api/investments/refresh-prices").json()
    assert refresh["provider"] == "none" and refresh["updated"] == 0


def test_goal_contributions_do_not_change_balances_or_net_worth(user):
    acc = user.account("Savings", opening="50000")
    before_nw = user.get("/api/dashboard?days=30").json()["net_worth"]
    goal = user.post("/api/goals", json={"name": "Laptop", "target_amount": "90000", "target_date": "2030-12-31"}).json()
    user.post(f"/api/goals/{goal['id']}/contribute", json={"amount": "20000"})
    assert user.balance(acc["id"]) == "50000.00"
    assert user.get("/api/dashboard?days=30").json()["net_worth"] == before_nw
    updated = next(g for g in user.get("/api/goals").json() if g["id"] == goal["id"])
    assert updated["current_amount"] == "20000.00"
    assert updated["remaining_amount"] == "70000.00"
    assert updated["progress_percentage"] == "22.2"


def test_goal_withdrawal_cannot_exceed_saved(user):
    goal = user.post("/api/goals", json={"name": "Trip", "target_amount": "1000", "target_date": "2030-01-01"}).json()
    user.post(f"/api/goals/{goal['id']}/contribute", json={"amount": "100"})
    assert user.post(f"/api/goals/{goal['id']}/withdraw", json={"amount": "101"}).status_code == 422
    assert user.post(f"/api/goals/{goal['id']}/withdraw", json={"amount": "40"}).status_code == 201


def test_monthly_required_contribution(user):
    target = date.today().replace(day=1) + timedelta(days=400)
    goal = user.post("/api/goals", json={"name": "Bike", "target_amount": "120000", "target_date": target.isoformat()}).json()
    months = months_until(target, date.today())
    expected = (Decimal("120000") / months).quantize(Decimal("0.01"), rounding="ROUND_CEILING")
    assert Decimal(goal["monthly_required"]) == expected


def test_subscription_payment_recorded_exactly_once(user):
    acc = user.account("Card", account_type="credit_card", opening="0")
    sub = user.post("/api/subscriptions", json={"name": "Streaming", "amount": "199.00", "frequency": "monthly",
                                                "next_payment_date": date.today().isoformat(), "account_id": acc["id"]}).json()
    cycle = {"due_date": sub["next_payment_date"]}
    first = user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json=cycle)
    assert first.status_code == 201, first.text
    assert user.balance(acc["id"]) == "-199.00"
    assert user.get("/api/transactions").json()["total"] == 1
    replay = user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json=cycle)
    assert replay.status_code == 409
    assert user.balance(acc["id"]) == "-199.00"
    assert user.get("/api/transactions").json()["total"] == 1


def test_subscription_advances_to_next_cycle_and_rejects_replay(user):
    acc = user.account("Card", account_type="credit_card")
    due = date(2026, 1, 31)
    sub = user.post("/api/subscriptions", json={"name": "Cloud", "amount": "100", "frequency": "monthly",
                                                "next_payment_date": due.isoformat(), "account_id": acc["id"]}).json()
    paid = user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json={"due_date": due.isoformat()})
    assert paid.status_code == 201
    assert paid.json()["subscription"]["next_payment_date"] == "2026-02-28"
    assert user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json={"due_date": "2026-02-28"}).status_code == 201
    assert user.balance(acc["id"]) == "-200.00"
    assert user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json={"due_date": "2026-01-31"}).status_code == 409


def test_subscription_totals_normalise_frequencies(user):
    acc = user.account("Card", account_type="credit_card")
    for name, amount, freq in [("A", "120", "annually"), ("B", "30", "quarterly"), ("C", "10", "monthly")]:
        user.post("/api/subscriptions", json={"name": name, "amount": amount, "frequency": freq,
                                              "next_payment_date": date.today().isoformat(), "account_id": acc["id"]})
    totals = user.get("/api/subscriptions").json()
    assert totals["monthly_total"] == "30.00"
    assert totals["annual_total"] == "360.00"


def test_decimal_arithmetic_has_no_float_drift(user):
    acc = user.account("Main", opening="0.10")
    for _ in range(10):
        user.tx(account_id=acc["id"], transaction_type="income", amount="0.10", category_id=user.category("Gifts", "income"))
    assert user.balance(acc["id"]) == "1.10"
    assert str(to_money(Decimal("0.1") + Decimal("0.2"))) == "0.30"
    assert user.get("/api/dashboard?days=30").json()["monthly_income"] == "1.00"


def test_indian_amounts_round_trip_exactly(user):
    acc = user.account("Main", opening="125000")
    assert user.balance(acc["id"]) == "125000.00"
