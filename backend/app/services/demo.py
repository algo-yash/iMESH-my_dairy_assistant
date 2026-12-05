"""Sample data for demos. It lives in its own user (flagged is_demo) so it can never mix with real records,
and reset only deletes that flagged user."""
import random
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Account, Category, FinancialGoal, Investment, Subscription, Transaction, User
from app.models.category import DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES
from app.schemas.finance import TransactionIn
from app.services import ledger
from app.services.dates import add_months

DEMO_EMAIL = "sample.user@monarch-demo.dev"
DEMO_PASSWORD = "sample-password-2026"
SAMPLE = " (Sample)"


def _demo_user(db: Session) -> User | None:
    return db.scalar(select(User).where(User.email == DEMO_EMAIL))


def reset_demo(db: Session) -> None:
    user = _demo_user(db)
    if user is None:
        return
    if not (user.preferences or {}).get("is_demo"):
        raise RuntimeError("Refusing to delete: the sample account is not flagged as demo data")
    db.delete(user)
    db.commit()


def seed_demo(db: Session, seed: int = 42) -> User:
    reset_demo(db)
    rng = random.Random(seed)
    user = User(email=DEMO_EMAIL, name="Sample Ananya", password_hash=hash_password(DEMO_PASSWORD),
                preferences={"is_demo": True, "theme": "dark", "ai_consent": False})
    db.add(user)
    db.flush()
    for name in DEFAULT_EXPENSE_CATEGORIES:
        db.add(Category(user_id=user.id, name=name, type="expense", is_custom=False))
    for name in DEFAULT_INCOME_CATEGORIES:
        db.add(Category(user_id=user.id, name=name, type="income", is_custom=False))
    db.commit()

    cats = {c.name: c for c in db.scalars(select(Category).where(Category.user_id == user.id, Category.type == "expense"))}
    income_cats = {c.name: c for c in db.scalars(select(Category).where(Category.user_id == user.id, Category.type == "income"))}
    today = date.today()
    start = add_months(today.replace(day=1), -5)

    savings = Account(user_id=user.id, name="HDFC Savings" + SAMPLE, institution="Sample Bank",
                      account_type="savings_bank", opening_balance=Decimal("240000"), current_balance=Decimal("240000"),
                      color="#42D392")
    current = Account(user_id=user.id, name="ICICI Current" + SAMPLE, institution="Sample Bank",
                      account_type="current", opening_balance=Decimal("35000"), current_balance=Decimal("35000"),
                      color="#6366f1")
    cash = Account(user_id=user.id, name="Cash wallet" + SAMPLE, institution="",
                   account_type="cash", opening_balance=Decimal("4000"), current_balance=Decimal("4000"), color="#F5BC62")
    card = Account(user_id=user.id, name="Card" + SAMPLE, institution="Sample Card",
                   account_type="credit_card", opening_balance=Decimal("0"), current_balance=Decimal("0"), color="#FF6565")
    fd = Account(user_id=user.id, name="Fixed deposit" + SAMPLE, institution="Sample Bank",
                 account_type="fixed_deposit", opening_balance=Decimal("150000"), current_balance=Decimal("150000"),
                 color="#8AE6B7")
    db.add_all([savings, current, cash, card, fd])
    db.commit()

    def tx(account, kind, amount, category, day, description, merchant=None, category_map=None):
        lookup = category_map or cats
        ledger.create_transaction(db, user, TransactionIn(
            amount=str(amount), transaction_type=kind, account_id=account.id,
            category_id=lookup[category].id if category else None, date=day,
            description=description + SAMPLE, merchant=merchant, tags=["sample"],
        ))

    plan = [
        (current, "expense", 16000, "Rent", 1, "Rent", "Sample Landlord"),
        (card, "expense", 6200, "Groceries", 4, "Groceries", "Sample Mart"),
        (card, "expense", 2800, "Food", 9, "Restaurant dinner", "Sample Bistro"),
        (cash, "expense", 1200, "Transport", 11, "Auto rickshaw", None),
        (card, "expense", 2600, "Fuel", 13, "Petrol", "Sample Fuel"),
        (card, "expense", 3800, "Shopping", 17, "Clothing", "Sample Store"),
        (card, "expense", 1400, "Entertainment", 21, "Movie and dining out", None),
        (current, "expense", 1850, "Bills", 3, "Electricity bill", "Sample Power"),
        (current, "expense", 999, "Bills", 6, "Broadband", "Sample Net"),
        (current, "expense", 1200, "Healthcare", 14, "Pharmacy and checkup", None),
        (current, "expense", 2500, "Education", 16, "Online course", "Sample Academy"),
        (current, "expense", 1951, "Other", 19, "Health insurance premium", "Sample Insurance"),
    ]
    month = start
    while month <= today:
        if month.day != 1:
            raise RuntimeError("month cursor must start on the 1st")
        pay_day = month.replace(day=1)
        if pay_day <= today:
            tx(savings, "income", 85000, "Salary", pay_day, "Monthly salary", "Sample Employer", income_cats)
        if month.month == 3:
            tx(savings, "income", 4200, "Interest", month.replace(day=28), "Bank interest", "Sample Bank", income_cats)
        for acc, kind, base, category, day, desc, merchant in plan:
            when = month.replace(day=day)
            if when > today:
                continue
            jitter = Decimal(str(round(rng.uniform(0.97, 1.03), 4)))
            amount = (Decimal(base) * jitter).quantize(Decimal("0.01"))
            tx(acc, kind, amount, category, when, desc, merchant)
        month = add_months(month, 1)

    dinner_expense = db.scalar(select(Transaction).where(
        Transaction.user_id == user.id, Transaction.description == "Restaurant dinner" + SAMPLE
    ).order_by(Transaction.date.desc()))
    if dinner_expense is not None:
        ledger.create_transaction(db, user, TransactionIn(
            amount="150", transaction_type="income", account_id=card.id, category_id=None,
            refund_of_id=dinner_expense.id, date=today, description="Partial refund" + SAMPLE, tags=["sample"],
        ))

    ledger.create_transaction(db, user, TransactionIn(
        amount="20000", transaction_type="transfer", account_id=savings.id, to_account_id=current.id,
        date=today.replace(day=1), description="Top-up to current account" + SAMPLE, tags=["sample"],
    ))
    ledger.create_transaction(db, user, TransactionIn(
        amount="10000", transaction_type="transfer", account_id=savings.id, to_account_id=card.id,
        date=today.replace(day=1), description="Card bill payment" + SAMPLE, tags=["sample"],
    ))

    from app.models.records import Budget
    m_start = today.replace(day=1)
    m_end = add_months(m_start, 1) - timedelta(days=1)
    for name, amount, cat in [("Food & dining", "5000", "Food"), ("Groceries", "9000", "Groceries"),
                              ("Overall spending", "45000", None)]:
        db.add(Budget(user_id=user.id, name=name + SAMPLE, category_id=cats[cat].id if cat else None,
                      amount=Decimal(amount), period_start=m_start, period_end=m_end))
    db.commit()

    for name, ticker, cls, qty, avg, cur in [
        ("Nifty 50 ETF", "NIFTYBEES", "ETFs", "120", "245.50", "268.40"),
        ("Infosys", "INFY", "Indian Equities", "25", "1480.00", "1622.35"),
        ("Sovereign gold bond", "SGB-2029", "Gold", "3", "6120.00", "7050.00"),
        ("Liquid mutual fund", "", "Mutual Funds", "410.25", "104.80", "109.12"),
    ]:
        db.add(Investment(user_id=user.id, asset_name=name + SAMPLE, ticker=ticker or None, asset_class=cls,
                          quantity=Decimal(qty), avg_purchase_price=Decimal(avg), current_price=Decimal(cur),
                          price_source="manual", purchase_date=today - timedelta(days=200)))
    db.commit()

    for name, target, saved, months_out in [("Emergency fund", "300000", "120000", 18),
                                            ("New laptop", "150000", "45000", 6),
                                            ("Goa trip", "60000", "18000", 9)]:
        db.add(FinancialGoal(user_id=user.id, name=name + SAMPLE, target_amount=Decimal(target),
                             current_amount=Decimal(saved), target_date=add_months(today, months_out)))
    db.commit()

    subs = [
        ("Streaming plus" + SAMPLE, "649", "monthly", today + timedelta(days=4), card, "Entertainment"),
        ("Cloud storage" + SAMPLE, "199", "monthly", today + timedelta(days=11), card, "Subscriptions"),
        ("Gym membership" + SAMPLE, "2400", "quarterly", today + timedelta(days=20), current, "Healthcare"),
        ("Domain renewal" + SAMPLE, "999", "annually", today + timedelta(days=120), current, "Subscriptions"),
    ]
    for name, amount, freq, nxt, acc, cat in subs:
        db.add(Subscription(user_id=user.id, name=name, amount=Decimal(amount), frequency=freq,
                            next_payment_date=nxt, account_id=acc.id, category_id=cats[cat].id, status="active"))
    db.commit()
    return user
