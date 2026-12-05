"""Authentication, authorization and user isolation."""
from datetime import date

from app.core.security import auth_rate_limiter


def test_cannot_read_another_users_account_transaction_or_budget(make_user):
    alice = make_user("alice@example.com", "Alice")
    bob = make_user("bob@example.com", "Bob")
    acc = alice.account("Alice Main", opening="5000")
    tx = alice.tx(account_id=acc["id"], transaction_type="expense", amount="10", category_id=alice.category("Food"))
    budget = alice.post("/api/budgets", json={"name": "B", "amount": "100", "period_start": "2026-01-01",
                                              "period_end": "2026-12-31"}).json()

    assert bob.get(f"/api/transactions/{tx['id']}").status_code == 404
    assert bob.patch(f"/api/transactions/{tx['id']}", json={"amount": "1"}).status_code == 404
    assert bob.delete(f"/api/transactions/{tx['id']}").status_code == 404
    assert bob.post(f"/api/accounts/{acc['id']}/adjustments", json={"new_balance": "0", "reason": "hack"}).status_code == 404
    assert bob.delete(f"/api/budgets/{budget['id']}").status_code == 404
    assert bob.post("/api/transactions", json={"amount": "5", "transaction_type": "expense", "account_id": acc["id"],
                                               "date": date.today().isoformat(), "description": "x"}).status_code == 404
    assert bob.get("/api/accounts").json() == []
    assert alice.balance(acc["id"]) == "4990.00"


def test_cannot_use_another_users_category(make_user):
    alice = make_user("alice@example.com")
    bob = make_user("bob@example.com")
    acc = bob.account("Bob", opening="100")
    r = bob.post("/api/transactions", json={"amount": "5", "transaction_type": "expense", "account_id": acc["id"],
                                            "category_id": alice.category("Food"), "date": date.today().isoformat(),
                                            "description": "x"})
    assert r.status_code == 404


def test_unauthenticated_requests_are_rejected(client):
    for path in ["/api/accounts", "/api/transactions", "/api/dashboard", "/api/auth/me", "/api/settings/export"]:
        assert client.get(path).status_code == 401, path


def test_invalid_token_rejected(client):
    r = client.get("/api/accounts", headers={"Authorization": "Bearer not-a-token"})
    assert r.status_code == 401


def test_login_wrong_password_and_correct_password(client, make_user):
    make_user("carol@example.com")
    assert client.post("/api/auth/login", json={"email": "carol@example.com", "password": "wrong-password"}).status_code == 401
    ok = client.post("/api/auth/login", json={"email": "carol@example.com", "password": "correct-horse-1"})
    assert ok.status_code == 200 and ok.json()["access_token"]


def test_duplicate_registration_is_generic(client, make_user):
    make_user("dup@example.com")
    r = client.post("/api/auth/register", json={"name": "x", "email": "dup@example.com", "password": "another-password"})
    assert r.status_code == 400
    assert "already" not in r.json()["detail"].lower()


def test_refresh_token_issues_new_access_token(client, make_user):
    tokens = client.post("/api/auth/register", json={"name": "R", "email": "r@example.com", "password": "long-enough-pw"}).json()
    r = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r.status_code == 200 and r.json()["access_token"]
    assert client.post("/api/auth/refresh", json={"refresh_token": tokens["access_token"]}).status_code == 401


def test_logout_everywhere_invalidates_existing_tokens(make_user, client):
    user = make_user("logout@example.com")
    assert user.get("/api/auth/me").status_code == 200
    assert user.post("/api/auth/logout").status_code == 204
    assert user.get("/api/auth/me").status_code == 401


def test_password_change_invalidates_old_sessions(make_user, client):
    user = make_user("pw@example.com")
    r = user.post("/api/auth/change-password", json={"old_password": "correct-horse-1", "new_password": "new-strong-pass"})
    assert r.status_code == 200
    assert user.get("/api/auth/me").status_code == 401


def test_password_change_requires_current_password(make_user):
    user = make_user("pw2@example.com")
    assert user.post("/api/auth/change-password", json={"old_password": "nope-nope", "new_password": "new-strong-pass"}).status_code == 400


def test_auth_endpoints_are_rate_limited(client, make_user):
    make_user("rl@example.com")
    original = auth_rate_limiter.limit
    auth_rate_limiter.limit = 3
    try:
        statuses = [client.post("/api/auth/login", json={"email": "rl@example.com", "password": "x-wrong-pw"}).status_code
                    for _ in range(5)]
    finally:
        auth_rate_limiter.limit = original
    assert 429 in statuses


def test_account_deletion_requires_password_and_removes_data(make_user):
    user = make_user("gone@example.com")
    user.account("Temp", opening="10")
    assert user.post("/api/settings/account-delete", json={"password": "bad-password-x"}).status_code == 400
    assert user.post("/api/settings/account-delete", json={"password": "correct-horse-1"}).status_code == 204
    assert user.get("/api/auth/me").status_code == 401


def test_data_export_excludes_password_hash(make_user):
    user = make_user("exp@example.com")
    user.account("Main", opening="10")
    body = user.get("/api/settings/export").json()
    assert "password_hash" not in str(body)
    assert len(body["accounts"]) == 1


def test_unknown_profile_preferences_rejected(make_user):
    user = make_user("pref@example.com")
    r = user.client.patch("/api/auth/me", json={"preferences": {"is_admin": True}}, headers=user.headers)
    assert r.status_code == 422
