from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import JSON, CheckConstraint, Date, DateTime, ForeignKey, Index, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.user import _uuid


class Transaction(Base):
    """Ledger row. Amounts are always positive; direction comes from transaction_type and transfer_direction.

    - income: increases account balance. A refund is an income row with refund_of_id set; it is excluded
      from income totals and netted against the original expense's category in expense totals.
    - expense: decreases account balance.
    - transfer: one row per side. transfer_direction 'out' debits the source, 'in' credits the destination.
      Both rows share transfer_pair_id and are excluded from income and expense totals.
    """

    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_transactions_amount_positive"),
        CheckConstraint("transaction_type IN ('income','expense','transfer')", name="ck_transactions_type"),
        CheckConstraint(
            "(transaction_type = 'transfer') = (transfer_direction IS NOT NULL)",
            name="ck_transactions_transfer_direction",
        ),
        CheckConstraint("transfer_direction IS NULL OR transfer_direction IN ('in','out')", name="ck_transactions_direction"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_transactions_idempotency"),
        Index("ix_transactions_user_date", "user_id", "date"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id: Mapped[str | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"), nullable=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False)
    transaction_type: Mapped[str] = mapped_column(String(10), nullable=False)
    transfer_direction: Mapped[str | None] = mapped_column(String(3), nullable=True)
    transfer_pair_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    refund_of_id: Mapped[str | None] = mapped_column(
        ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    merchant: Mapped[str | None] = mapped_column(String(120), nullable=True)
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    tags: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc)
    )
