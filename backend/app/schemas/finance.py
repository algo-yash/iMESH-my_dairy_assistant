from datetime import date, datetime
from datetime import date as _date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.models.account import ACCOUNT_TYPES
from app.models.subscription import FREQUENCIES

AccountTypeLiteral = Literal["savings_bank", "current", "cash", "credit_card", "fixed_deposit", "savings", "investment", "other"]
HEX_COLOR = r"^#[0-9A-Fa-f]{6}$"
assert set(ACCOUNT_TYPES) == set(AccountTypeLiteral.__args__)


class AccountIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    institution: str = Field(default="", max_length=120)
    account_type: AccountTypeLiteral
    opening_balance: str = "0"
    currency: str = Field(default="INR", pattern=r"^[A-Z]{3}$")
    color: str = Field(default="#42D392", pattern=HEX_COLOR)
    account_alias: str | None = Field(default=None, max_length=40)


class AccountPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    institution: str | None = Field(default=None, max_length=120)
    color: str | None = Field(default=None, pattern=HEX_COLOR)
    account_alias: str | None = Field(default=None, max_length=40)


class AccountOut(BaseModel):
    id: str
    name: str
    institution: str
    account_type: str
    opening_balance: str
    current_balance: str
    currency: str
    color: str
    account_alias: str | None
    is_archived: bool
    created_at: datetime


class AdjustmentIn(BaseModel):
    new_balance: str
    reason: str = Field(min_length=3, max_length=300)


class AdjustmentOut(BaseModel):
    id: str
    delta: str
    previous_balance: str
    new_balance: str
    reason: str
    created_at: datetime


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    type: Literal["income", "expense"]
    color: str | None = Field(default=None, pattern=HEX_COLOR)


class CategoryOut(BaseModel):
    id: str
    name: str
    type: str
    color: str | None
    is_custom: bool


def _clean_tags(tags: list[str] | None) -> list[str] | None:
    if tags is None:
        return None
    cleaned = []
    for t in tags:
        t = t.strip()
        if not t:
            continue
        if len(t) > 40:
            raise ValueError("Tags must be 40 characters or fewer")
        if t not in cleaned:
            cleaned.append(t)
    if len(cleaned) > 20:
        raise ValueError("At most 20 tags")
    return cleaned


class TransactionIn(BaseModel):
    amount: str
    transaction_type: Literal["income", "expense", "transfer"]
    category_id: str | None = None
    account_id: str
    to_account_id: str | None = None
    refund_of_id: str | None = None
    date: _date
    description: str = Field(min_length=1, max_length=200)
    merchant: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    tags: list[str] = Field(default_factory=list)

    @field_validator("tags")
    @classmethod
    def _normalise_tags(cls, v: list[str]) -> list[str]:
        return _clean_tags(v) or []


class TransactionPatch(BaseModel):
    amount: str | None = None
    category_id: str | None = None
    account_id: str | None = None
    to_account_id: str | None = None
    date: _date | None = None
    description: str | None = Field(default=None, min_length=1, max_length=200)
    merchant: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    tags: list[str] | None = None

    @field_validator("tags")
    @classmethod
    def _normalise_tags(cls, v: list[str] | None) -> list[str] | None:
        return _clean_tags(v)


class TransactionOut(BaseModel):
    id: str
    amount: str
    transaction_type: str
    transfer_direction: str | None
    transfer_pair_id: str | None
    refund_of_id: str | None
    category_id: str | None
    category_name: str | None
    account_id: str
    account_name: str
    counterparty_account_name: str | None
    date: _date
    description: str
    merchant: str | None
    notes: str | None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class TransactionPage(BaseModel):
    items: list[TransactionOut]
    total: int
    page: int
    per_page: int
    pages: int


class BudgetIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category_id: str | None = None
    amount: str
    period_start: date
    period_end: date
    alert_thresholds: list[int] = Field(default_factory=lambda: [70, 85, 100])

    @field_validator("alert_thresholds")
    @classmethod
    def _thresholds(cls, v: list[int]) -> list[int]:
        if not v or any(t < 1 or t > 100 for t in v):
            raise ValueError("Thresholds must be between 1 and 100")
        return sorted(set(v))


class BudgetOut(BaseModel):
    id: str
    name: str
    category_id: str | None
    category_name: str | None
    amount: str
    spent: str
    remaining: str
    utilization_pct: str
    status: Literal["normal", "approaching", "exceeded"]
    period_start: date
    period_end: date
    alert_thresholds: list[int]


class InvestmentIn(BaseModel):
    asset_name: str = Field(min_length=1, max_length=120)
    ticker: str | None = Field(default=None, max_length=32)
    asset_class: Literal[
        "Indian Equities", "US Equities", "ETFs", "Mutual Funds", "Gold", "Bonds",
        "Fixed Deposits", "Cryptocurrency", "Other",
    ]
    quantity: str
    avg_purchase_price: str
    current_price: str
    purchase_date: date


class PriceUpdateIn(BaseModel):
    current_price: str


class InvestmentOut(BaseModel):
    id: str
    asset_name: str
    ticker: str | None
    asset_class: str
    quantity: str
    avg_purchase_price: str
    current_price: str
    price_source: str
    price_updated_at: datetime | None
    purchase_date: date
    invested_value: str
    current_value: str
    unrealized_pnl: str
    pnl_percentage: str
    created_at: datetime


class GoalIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    target_amount: str
    current_amount: str = "0"
    target_date: date
    account_id: str | None = None
    notes: str | None = Field(default=None, max_length=1000)


class GoalMovementIn(BaseModel):
    amount: str
    note: str | None = Field(default=None, max_length=300)


class GoalMovementOut(BaseModel):
    id: str
    kind: str
    amount: str
    note: str | None
    occurred_at: datetime


class GoalOut(BaseModel):
    id: str
    name: str
    target_amount: str
    current_amount: str
    target_date: date
    account_id: str | None
    notes: str | None
    progress_percentage: str
    remaining_amount: str
    monthly_required: str
    estimated_completion_date: date | None
    created_at: datetime


class SubscriptionIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    amount: str
    frequency: Literal["weekly", "monthly", "quarterly", "half_yearly", "annually"]
    next_payment_date: date
    category_id: str | None = None
    account_id: str


class SubscriptionOut(BaseModel):
    id: str
    name: str
    amount: str
    frequency: str
    next_payment_date: date
    category_id: str | None
    category_name: str | None
    account_id: str
    account_name: str
    status: str
    monthly_equivalent: str
    annual_equivalent: str
    created_at: datetime


assert set(FREQUENCIES) == set(SubscriptionIn.model_fields["frequency"].annotation.__args__)
