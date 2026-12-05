"""Financial accuracy: balances, transfers, edits, deletes, refunds, idempotency and validation."""
from datetime import date



def test_expense_decreases_account_balance(user):
    acc = user.account("Main", opening="1000.00")
    user.tx(account_id=acc["id"], transaction_type="expense", amount="250.50", category_id=user.category("Food"))
    assert user.balance(acc["id"]) == "749.50"


def test_income_increases_account_balance(user):
    acc = user.account("Main", opening="1000.00")
    user.tx(account_id=acc["id"], transaction_type="income", amount="85000", category_id=user.category("Salary", "income"))
    assert user.balance(acc["id"]) == "86000.00"


def test_transfer_moves_money_and_preserves_net_worth(user):
    a = user.account("Current", opening="5000")
    b = user.account("Savings", opening="1000")
    before = user.get("/api/dashboard?days=30").json()["net_worth"]
    user.tx(transaction_type="transfer", account_id=a["id"], to_account_id=b["id"], amount="1200.00")
    assert user.balance(a["id"]) == "3800.00"
    assert user.balance(b["id"]) == "2200.00"
    assert user.get("/api/dashboard?days=30").json()["net_worth"] == before


def test_transfers_never_count_as_income_or_expense(user):
    a = user.account("Current", opening="5000")
    b = user.account("Savings", opening="0")
    user.tx(transaction_type="transfer", account_id=a["id"], to_account_id=b["id"], amount="700")
    dash = user.get("/api/dashboard?days=30").json()
    assert dash["monthly_income"] == "0.00"
    assert dash["monthly_expenses"] == "0.00"
    analytics = user.get("/api/analytics?days=30").json()
    assert all(r["income"] == "0.00" and r["expenses"] == "0.00" for r in analytics["monthly"])
    listing = user.get("/api/transactions").json()
    assert listing["total"] == 1 and listing["items"][0]["transaction_type"] == "transfer"
    assert listing["items"][0]["counterparty_account_name"] == "Savings"


def test_editing_amount_updates_balance_and_dashboard(user):
    acc = user.account("Main", opening="1000")
    tx = user.tx(account_id=acc["id"], transaction_type="expense", amount="100", category_id=user.category("Food"))
    assert user.balance(acc["id"]) == "900.00"
    r = user.patch(f"/api/transactions/{tx['id']}", json={"amount": "400.00"})
    assert r.status_code == 200, r.text
    assert user.balance(acc["id"]) == "600.00"
    assert user.get("/api/dashboard?days=30").json()["monthly_expenses"] == "400.00"


def test_editing_transfer_amount_updates_both_legs(user):
    a = user.account("A", opening="1000")
    b = user.account("B", opening="0")
    tx = user.tx(transaction_type="transfer", account_id=a["id"], to_account_id=b["id"], amount="100")
    r = user.patch(f"/api/transactions/{tx['id']}", json={"amount": "250"})
    assert r.status_code == 200, r.text
    assert user.balance(a["id"]) == "750.00"
    assert user.balance(b["id"]) == "250.00"


def test_moving_expense_to_another_account_updates_both_balances(user):
    a = user.account("A", opening="1000")
    b = user.account("B", opening="1000")
    tx = user.tx(account_id=a["id"], transaction_type="expense", amount="300", category_id=user.category("Food"))
    user.patch(f"/api/transactions/{tx['id']}", json={"account_id": b["id"]})
    assert user.balance(a["id"]) == "1000.00"
    assert user.balance(b["id"]) == "700.00"


def test_deleting_expense_restores_balance(user):
    acc = user.account("Main", opening="1000")
    tx = user.tx(account_id=acc["id"], transaction_type="expense", amount="333.33", category_id=user.category("Food"))
    assert user.delete(f"/api/transactions/{tx['id']}").status_code == 204
    assert user.balance(acc["id"]) == "1000.00"


def test_deleting_transfer_removes_both_legs(user):
    a = user.account("A", opening="1000")
    b = user.account("B", opening="0")
    tx = user.tx(transaction_type="transfer", account_id=a["id"], to_account_id=b["id"], amount="400")
    assert user.delete(f"/api/transactions/{tx['id']}").status_code == 204
    assert user.balance(a["id"]) == "1000.00"
    assert user.balance(b["id"]) == "0.00"


def test_refund_restores_cash_and_reduces_net_expense(user):
    acc = user.account("Card", account_type="current", opening="2000")
    food = user.category("Food")
    expense = user.tx(account_id=acc["id"], transaction_type="expense", amount="800", category_id=food)
    refund = user.tx(account_id=acc["id"], transaction_type="income", amount="300", refund_of_id=expense["id"],
                     description="Refund")
    assert refund["category_id"] == food
    assert user.balance(acc["id"]) == "1500.00"
    dash = user.get("/api/dashboard?days=30").json()
    assert dash["monthly_expenses"] == "500.00"
    assert dash["monthly_income"] == "0.00"


def test_refund_cannot_exceed_original_expense(user):
    acc = user.account("Card", opening="2000")
    expense = user.tx(account_id=acc["id"], transaction_type="expense", amount="100", category_id=user.category("Food"))
    user.tx(account_id=acc["id"], transaction_type="income", amount="60", refund_of_id=expense["id"], description="R1")
    r = user.post("/api/transactions", json={"amount": "50", "transaction_type": "income", "account_id": acc["id"],
                                             "date": date.today().isoformat(), "description": "R2",
                                             "refund_of_id": expense["id"]})
    assert r.status_code == 422
    assert user.balance(acc["id"]) == "1960.00"


def test_expense_with_refunds_cannot_be_deleted(user):
    acc = user.account("Card", opening="2000")
    expense = user.tx(account_id=acc["id"], transaction_type="expense", amount="100", category_id=user.category("Food"))
    refund = user.tx(account_id=acc["id"], transaction_type="income", amount="40", refund_of_id=expense["id"], description="R")
    assert user.delete(f"/api/transactions/{expense['id']}").status_code == 409
    assert user.delete(f"/api/transactions/{refund['id']}").status_code == 204
    assert user.balance(acc["id"]) == "1900.00"


def test_expense_amount_cannot_drop_below_recorded_refunds(user):
    acc = user.account("Card", opening="2000")
    expense = user.tx(account_id=acc["id"], transaction_type="expense", amount="100", category_id=user.category("Food"))
    user.tx(account_id=acc["id"], transaction_type="income", amount="60", refund_of_id=expense["id"], description="R")
    assert user.patch(f"/api/transactions/{expense['id']}", json={"amount": "50"}).status_code == 422


def test_transfer_requires_same_currency(user):
    a = user.account("INR", opening="100")
    b = user.post("/api/accounts", json={"name": "USD", "account_type": "other", "currency": "USD"}).json()
    r = user.post("/api/transactions", json={"amount": "10", "transaction_type": "transfer", "account_id": a["id"],
                                             "to_account_id": b["id"], "date": date.today().isoformat(), "description": "x"})
    assert r.status_code == 422


def test_transfer_to_same_account_rejected(user):
    a = user.account("A", opening="100")
    r = user.post("/api/transactions", json={"amount": "10", "transaction_type": "transfer", "account_id": a["id"],
                                             "to_account_id": a["id"], "date": date.today().isoformat(), "description": "x"})
    assert r.status_code == 422


def test_category_type_must_match_transaction_type(user):
    acc = user.account("Main", opening="100")
    r = user.post("/api/transactions", json={"amount": "10", "transaction_type": "expense", "account_id": acc["id"],
                                             "category_id": user.category("Salary", "income"),
                                             "date": date.today().isoformat(), "description": "x"})
    assert r.status_code == 422


def test_amount_must_be_positive_and_two_decimal_places(user):
    acc = user.account("Main", opening="100")
    for bad in ("0", "-5", "abc", "NaN"):
        r = user.post("/api/transactions", json={"amount": bad, "transaction_type": "income", "account_id": acc["id"],
                                                 "date": date.today().isoformat(), "description": "x"})
        assert r.status_code == 422, bad


def test_idempotency_key_prevents_double_submit(user):
    acc = user.account("Main", opening="100")
    body = {"amount": "50", "transaction_type": "income", "account_id": acc["id"],
            "date": date.today().isoformat(), "description": "Gift"}
    first = user.client.post("/api/transactions", json=body, headers={**user.headers, "Idempotency-Key": "k-1"})
    second = user.client.post("/api/transactions", json=body, headers={**user.headers, "Idempotency-Key": "k-1"})
    assert first.status_code == 201 and second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    assert user.balance(acc["id"]) == "150.00"
    assert user.get("/api/transactions").json()["total"] == 1


def test_duplicate_transaction_creates_new_row_and_balance_effect(user):
    acc = user.account("Main", opening="1000")
    tx = user.tx(account_id=acc["id"], transaction_type="expense", amount="75", category_id=user.category("Food"))
    copy = user.post(f"/api/transactions/{tx['id']}/duplicate").json()
    assert copy["id"] != tx["id"]
    assert user.balance(acc["id"]) == "850.00"


def test_adjustment_is_audited_and_applied(user):
    acc = user.account("Main", opening="1000")
    user.tx(account_id=acc["id"], transaction_type="expense", amount="200", category_id=user.category("Food"))
    r = user.post(f"/api/accounts/{acc['id']}/adjustments", json={"new_balance": "850", "reason": "Bank statement correction"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["previous_balance"] == "800.00" and body["delta"] == "50.00" and body["new_balance"] == "850.00"
    assert user.balance(acc["id"]) == "850.00"
    assert user.post(f"/api/accounts/{acc['id']}/adjustments", json={"new_balance": "850", "reason": "no change"}).status_code == 422


def test_csv_export_neutralises_formula_injection(user):
    acc = user.account("Main", opening="100")
    user.tx(account_id=acc["id"], transaction_type="expense", amount="5", category_id=user.category("Food"),
            description='=HYPERLINK("http://evil")')
    body = user.get("/api/transactions/export.csv").text
    assert "'=HYPERLINK" in body
