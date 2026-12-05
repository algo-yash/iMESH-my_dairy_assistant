from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import Account, Category, Transaction


def owned_or_404(db: Session, model, record_id: str, user_id: str, label: str):
    obj = db.get(model, record_id)
    if obj is None or obj.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found")
    return obj


def owned_account(db: Session, user_id: str, account_id: str) -> Account:
    acc = owned_or_404(db, Account, account_id, user_id, "Account")
    if acc.is_archived:
        raise HTTPException(status_code=422, detail="Account is archived")
    return acc


def owned_category(db: Session, user_id: str, category_id: str, expected_type: str) -> Category:
    cat = owned_or_404(db, Category, category_id, user_id, "Category")
    if cat.type != expected_type:
        raise HTTPException(status_code=422, detail=f"Category '{cat.name}' is not an {expected_type} category")
    return cat


def owned_transaction(db: Session, user_id: str, tx_id: str) -> Transaction:
    return owned_or_404(db, Transaction, tx_id, user_id, "Transaction")
