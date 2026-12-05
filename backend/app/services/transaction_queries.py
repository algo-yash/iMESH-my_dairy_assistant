import csv
import io
from decimal import Decimal

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models import Account, Category, Transaction

SORTABLE = {
    "date": Transaction.date,
    "amount": Transaction.amount,
    "description": Transaction.description,
    "created_at": Transaction.created_at,
}
CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _base_filters(user_id: str, *, search=None, tx_type=None, category_id=None, account_id=None,
                  date_from=None, date_to=None, min_amount=None, max_amount=None) -> list:
    clauses = [Transaction.user_id == user_id, or_(Transaction.transfer_direction.is_(None), Transaction.transfer_direction == "out")]
    if search:
        pattern = f"%{search.strip()}%"
        clauses.append(or_(Transaction.description.ilike(pattern), Transaction.merchant.ilike(pattern),
                           Transaction.notes.ilike(pattern)))
    if tx_type:
        clauses.append(Transaction.transaction_type == tx_type)
    if category_id:
        clauses.append(Transaction.category_id == category_id)
    if account_id:
        clauses.append(Transaction.account_id == account_id)
    if date_from:
        clauses.append(Transaction.date >= date_from)
    if date_to:
        clauses.append(Transaction.date <= date_to)
    if min_amount is not None:
        clauses.append(Transaction.amount >= min_amount)
    if max_amount is not None:
        clauses.append(Transaction.amount <= max_amount)
    return clauses


def query_transactions(db: Session, user_id: str, *, sort="date", order="desc", page=1, per_page=20, **filters):
    clauses = _base_filters(user_id, **filters)
    total = db.scalar(select(func.count()).select_from(Transaction).where(and_(*clauses))) or 0

    sort_col = SORTABLE.get(sort, Transaction.date)
    ordering = sort_col.asc() if order == "asc" else sort_col.desc()
    stmt: Select = (
        select(Transaction, Account.name, Category.name)
        .join(Account, Account.id == Transaction.account_id)
        .outerjoin(Category, Category.id == Transaction.category_id)
        .where(and_(*clauses))
        .order_by(ordering, Transaction.created_at.desc(), Transaction.id)
        .offset((page - 1) * per_page)
        .limit(per_page)
    )
    rows = db.execute(stmt).all()

    pair_ids = [tx.transfer_pair_id for tx, _, _ in rows if tx.transfer_pair_id]
    counterparts: dict[str, str] = {}
    if pair_ids:
        other = aliased(Transaction)
        other_acc = aliased(Account)
        for pair_id, name in db.execute(
            select(other.transfer_pair_id, other_acc.name)
            .join(other_acc, other_acc.id == other.account_id)
            .where(other.transfer_pair_id.in_(pair_ids), other.transfer_direction == "in")
        ):
            counterparts[pair_id] = name

    items = []
    for tx, account_name, category_name in rows:
        items.append({
            "id": tx.id,
            "amount": str(Decimal(tx.amount)),
            "transaction_type": tx.transaction_type,
            "transfer_direction": tx.transfer_direction,
            "transfer_pair_id": tx.transfer_pair_id,
            "refund_of_id": tx.refund_of_id,
            "category_id": tx.category_id,
            "category_name": category_name,
            "account_id": tx.account_id,
            "account_name": account_name,
            "counterparty_account_name": counterparts.get(tx.transfer_pair_id) if tx.transfer_pair_id else None,
            "date": tx.date,
            "description": tx.description,
            "merchant": tx.merchant,
            "notes": tx.notes,
            "tags": tx.tags or [],
            "created_at": tx.created_at,
            "updated_at": tx.updated_at,
        })
    pages = max(1, -(-total // per_page))
    return {"items": items, "total": total, "page": page, "per_page": per_page, "pages": pages}


def _safe_cell(value) -> str:
    text = "" if value is None else str(value)
    if text.startswith(CSV_FORMULA_PREFIXES):
        return "'" + text
    return text


def transactions_csv(db: Session, user_id: str, **filters) -> str:
    """Full export of matching rows (no pagination). Cells that look like spreadsheet formulas are neutralised."""
    clauses = _base_filters(user_id, **filters)
    rows = db.execute(
        select(Transaction, Account.name, Category.name)
        .join(Account, Account.id == Transaction.account_id)
        .outerjoin(Category, Category.id == Transaction.category_id)
        .where(and_(*clauses))
        .order_by(Transaction.date, Transaction.created_at)
    ).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "Type", "Description", "Category", "Amount (INR)", "Account", "Merchant", "Tags", "Notes"])
    for tx, account_name, category_name in rows:
        writer.writerow([
            tx.date.strftime("%d %b %Y"), tx.transaction_type, _safe_cell(tx.description), _safe_cell(category_name),
            str(Decimal(tx.amount)), _safe_cell(account_name), _safe_cell(tx.merchant),
            _safe_cell(", ".join(tx.tags or [])), _safe_cell(tx.notes),
        ])
    return buf.getvalue()


def transaction_out(db: Session, tx: Transaction) -> dict:
    account_name = db.scalar(select(Account.name).where(Account.id == tx.account_id))
    category_name = db.scalar(select(Category.name).where(Category.id == tx.category_id)) if tx.category_id else None
    counterparty = None
    if tx.transfer_pair_id:
        other = aliased(Transaction)
        other_acc = aliased(Account)
        counterparty = db.scalar(
            select(other_acc.name).join(other, other.account_id == other_acc.id)
            .where(other.transfer_pair_id == tx.transfer_pair_id, other.transfer_direction == "in")
        )
    return {
        "id": tx.id,
        "amount": str(Decimal(tx.amount)),
        "transaction_type": tx.transaction_type,
        "transfer_direction": tx.transfer_direction,
        "transfer_pair_id": tx.transfer_pair_id,
        "refund_of_id": tx.refund_of_id,
        "category_id": tx.category_id,
        "category_name": category_name,
        "account_id": tx.account_id,
        "account_name": account_name,
        "counterparty_account_name": counterparty,
        "date": tx.date,
        "description": tx.description,
        "merchant": tx.merchant,
        "notes": tx.notes,
        "tags": tx.tags or [],
        "created_at": tx.created_at,
        "updated_at": tx.updated_at,
    }
