import os

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg2://postgres:monarch_test@localhost:5432/monarch_test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-0123456789abcdef0123456789abcdef")
os.environ.setdefault("AUTH_RATE_LIMIT_PER_MINUTE", "1000")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import Base, engine  # noqa: E402
from app.core.security import auth_rate_limiter  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield
    Base.metadata.drop_all(engine)


@pytest.fixture(autouse=True)
def clean_db():
    with engine.begin() as conn:
        tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
        conn.execute(text(f"TRUNCATE {tables} CASCADE"))
    auth_rate_limiter.hits.clear()
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


class Api:
    """Small helper that wraps one authenticated user's HTTP session."""

    def __init__(self, client: TestClient, token: str):
        self.client = client
        self.headers = {"Authorization": f"Bearer {token}"}

    def get(self, path, **kw):
        return self.client.get(path, headers=self.headers, **kw)

    def post(self, path, json=None, **kw):
        return self.client.post(path, json=json, headers=self.headers, **kw)

    def patch(self, path, json=None):
        return self.client.patch(path, json=json, headers=self.headers)

    def delete(self, path):
        return self.client.delete(path, headers=self.headers)

    def account(self, name, account_type="savings_bank", opening="0"):
        r = self.post("/api/accounts", json={"name": name, "account_type": account_type, "opening_balance": opening})
        assert r.status_code == 201, r.text
        return r.json()

    def balance(self, account_id) -> str:
        return next(a["current_balance"] for a in self.get("/api/accounts").json() if a["id"] == account_id)

    def category(self, name, kind="expense"):
        cats = self.get("/api/categories").json()
        return next(c["id"] for c in cats if c["name"] == name and c["type"] == kind)

    def tx(self, **body):
        body.setdefault("date", __import__("datetime").date.today().isoformat())
        body.setdefault("description", "Test")
        r = self.post("/api/transactions", json=body)
        assert r.status_code == 201, r.text
        return r.json()


@pytest.fixture
def make_user(client):
    def _make(email="a@example.com", name="Asha"):
        r = client.post("/api/auth/register", json={"name": name, "email": email, "password": "correct-horse-1"})
        assert r.status_code == 201, r.text
        return Api(client, r.json()["access_token"])
    return _make


@pytest.fixture
def user(make_user):
    return make_user()
