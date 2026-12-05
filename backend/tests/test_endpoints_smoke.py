"""Every read/write endpoint answers with the expected status on realistic data."""
from datetime import date, timedelta


def _seed(user):
    bank = user.account("HDFC Savings", opening="150000")
    card = user.account("Card", account_type="credit_card")
    food = user.category("Food")
    salary = user.category("Salary", "income")
    today = date.today()
    for i in range(12):
        d = (today - timedelta(days=i * 20)).isoformat()
        user.tx(account_id=bank["id"], transaction_type="income", amount="85000", category_id=salary, date=d, description="Salary")
        user.tx(account_id=card["id"], transaction_type="expense", amount="1234.56", category_id=food, date=d, description="Dinner")
    user.post("/api/budgets", json={"name": "Food", "amount": "5000", "category_id": food,
                                    "period_start": today.replace(day=1).isoformat(),
                                    "period_end": (today.replace(day=28) + timedelta(days=10)).isoformat()})
    sub = user.post("/api/subscriptions", json={"name": "OTT", "amount": "499", "frequency": "monthly",
                                                "next_payment_date": today.isoformat(), "account_id": card["id"]}).json()
    user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json={"due_date": today.isoformat()})
    user.post("/api/investments", json={"asset_name": "Nifty ETF", "ticker": "NIFTYBEES", "asset_class": "ETFs",
                                        "quantity": "100", "avg_purchase_price": "250", "current_price": "270",
                                        "purchase_date": "2025-06-01"})
    return bank, card


def test_dashboard_all_windows(user):
    _seed(user)
    for days in (7, 30, 90, 180, 365):
        r = user.get(f"/api/dashboard?days={days}")
        assert r.status_code == 200, (days, r.text)
        body = r.json()
        assert body["net_worth"] and body["cash_flow"]
    assert user.get("/api/dashboard?days=3").status_code == 422


def test_analytics_and_exports(user):
    _seed(user)
    body = user.get("/api/analytics?days=90&months=6").json()
    assert len(body["monthly"]) == 6 and body["category_spending"]
    assert len(body["net_worth_trend"]) == 6
    csv_body = user.get("/api/analytics/export.csv?months=6")
    assert csv_body.status_code == 200 and csv_body.text.startswith("Month,")
    tx_csv = user.get("/api/transactions/export.csv?type=expense")
    assert tx_csv.status_code == 200 and "Dinner" in tx_csv.text


def test_insights_are_deterministic_and_labelled(user):
    _seed(user)
    body = user.get("/api/insights").json()
    assert body["provider"] == "deterministic"
    assert body["external_ai"]["used"] is False
    assert all("method" in o for o in body["observations"])


def test_transaction_listing_filters_and_sorting(user):
    _seed(user)
    r = user.get("/api/transactions?type=expense&sort=amount&order=asc&per_page=5&page=2&search=dinner")
    assert r.status_code == 200
    body = r.json()
    assert body["per_page"] == 5 and body["page"] == 2
    assert all(i["transaction_type"] == "expense" for i in body["items"])
    assert user.get("/api/transactions?min_amount=1000&max_amount=2000").json()["total"] == 12


def test_notifications_flow(user):
    _seed(user)
    listing = user.get("/api/notifications").json()
    assert "items" in listing
    if listing["items"]:
        nid = listing["items"][0]["id"]
        assert user.post(f"/api/notifications/{nid}/read").status_code == 200
    assert user.post("/api/notifications/read-all").status_code == 204


def test_investment_manual_price_update_and_history(user):
    _seed(user)
    inv = user.get("/api/investments").json()["holdings"][0]
    r = user.patch(f"/api/investments/{inv['id']}/price", json={"current_price": "300.50"})
    assert r.status_code == 200 and r.json()["current_value"] == "30050.00"
    history = user.get(f"/api/investments/{inv['id']}/history").json()
    assert [h["kind"] for h in history] == ["buy", "price_update"]


def test_subscription_summary_and_status_toggle(user):
    _seed(user)
    summary = user.get("/api/subscriptions").json()
    assert summary["active_count"] == 1
    sub = summary["items"][0]
    assert user.post(f"/api/subscriptions/{sub['id']}/status?status=paused").json()["status"] == "paused"
    assert user.post(f"/api/subscriptions/{sub['id']}/mark-paid", json={"due_date": sub["next_payment_date"]}).status_code == 422


def test_account_detail_and_archive(user):
    bank, card = _seed(user)
    detail = user.get(f"/api/accounts/{bank['id']}").json()
    assert detail["account"]["current_balance"]
    assert len(detail["balance_trend"]) == 90
    assert user.post(f"/api/accounts/{card['id']}/archive").json()["is_archived"] is True
    assert card["id"] not in [a["id"] for a in user.get("/api/accounts").json()]


def test_categories_custom_lifecycle(user):
    created = user.post("/api/categories", json={"name": "Pets", "type": "expense"})
    assert created.status_code == 201
    assert user.post("/api/categories", json={"name": "Pets", "type": "expense"}).status_code == 409
    assert user.delete(f"/api/categories/{created.json()['id']}").status_code == 204
    food = user.category("Food")
    assert user.delete(f"/api/categories/{food}").status_code == 409


def test_goals_and_budgets_crud(user):
    _seed(user)
    goal = user.post("/api/goals", json={"name": "Emergency fund", "target_amount": "300000",
                                         "target_date": "2030-06-30", "current_amount": "10000"}).json()
    assert goal["current_amount"] == "10000.00"
    assert user.get(f"/api/goals/{goal['id']}/movements").json()[0]["kind"] == "contribution"
    budgets = user.get("/api/budgets").json()
    assert budgets and budgets[0]["status"] in ("normal", "approaching", "exceeded")
    assert user.delete(f"/api/goals/{goal['id']}").status_code == 204


def test_profile_and_preferences(user):
    r = user.client.patch("/api/auth/me", json={"preferences": {"theme": "dark", "ai_consent": False}}, headers=user.headers)
    assert r.status_code == 200 and r.json()["preferences"]["theme"] == "dark"
    assert user.get("/api/settings").json()["preferences"]["theme"] == "dark"
