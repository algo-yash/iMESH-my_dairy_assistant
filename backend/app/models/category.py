from sqlalchemy import Boolean, CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.user import _uuid

DEFAULT_EXPENSE_CATEGORIES = [
    "Food", "Groceries", "Transport", "Fuel", "Shopping", "Entertainment",
    "Bills", "Rent", "Healthcare", "Education", "Travel", "Subscriptions", "Other",
]
DEFAULT_INCOME_CATEGORIES = [
    "Salary", "Freelance", "Business", "Interest", "Dividends",
    "Investment returns", "Gifts", "Other",
]


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("user_id", "type", "name", name="uq_category_user_type_name"),
        CheckConstraint("type IN ('income','expense')", name="ck_category_type"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    type: Mapped[str] = mapped_column(String(10), nullable=False)
    color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    is_custom: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
