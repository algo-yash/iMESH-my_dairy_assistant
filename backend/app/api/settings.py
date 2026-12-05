from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, verify_password
from app.models import Account, Budget, Category, FinancialGoal, Investment, Subscription, Transaction, User
from app.services import audit

router = APIRouter(prefix="/api/settings", tags=["settings"])


class DeleteAccountRequest(BaseModel):
    password: str


def _rows(items) -> list[dict]:
    return [{k: _jsonable(v) for k, v in row.items()} for row in items]


def _jsonable(v):
    if hasattr(v, "isoformat"):
        return v.isoformat()
    if hasattr(v, "as_tuple"):
        return str(v)
    return v


def _row_dict(obj, skip=("user_id", "password_hash", "token_version")) -> dict:
    return {c.name: getattr(obj, c.name) for c in obj.__table__.columns if c.name not in skip}


@router.get("")
def get_settings(user: User = Depends(get_current_user)):
    return {
        "profile": {"name": user.name, "email": user.email, "currency": user.currency, "date_format": user.date_format},
        "preferences": user.preferences or {},
    }


@router.get("/export")
def export_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Full export of this user's records (no password hash or session data), as a JSON backup."""
    audit.record(db, user.id, "data.export", "user", user.id)
    db.commit()
    payload = {
        "format": "monarch-export-v1",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "profile": {"name": user.name, "email": user.email, "currency": user.currency},
        "accounts": _rows(_row_dict(a) for a in db.scalars(select(Account).where(Account.user_id == user.id))),
        "categories": _rows(_row_dict(c) for c in db.scalars(select(Category).where(Category.user_id == user.id))),
        "transactions": _rows(_row_dict(t) for t in db.scalars(select(Transaction).where(Transaction.user_id == user.id).order_by(Transaction.date))),
        "budgets": _rows(_row_dict(b) for b in db.scalars(select(Budget).where(Budget.user_id == user.id))),
        "investments": _rows(_row_dict(i) for i in db.scalars(select(Investment).where(Investment.user_id == user.id))),
        "goals": _rows(_row_dict(g) for g in db.scalars(select(FinancialGoal).where(FinancialGoal.user_id == user.id))),
        "subscriptions": _rows(_row_dict(s) for s in db.scalars(select(Subscription).where(Subscription.user_id == user.id))),
    }
    return JSONResponse(content=payload, headers={"Content-Disposition": 'attachment; filename="monarch-backup.json"'})


@router.post("/account-delete", status_code=204)
def delete_account(req: DeleteAccountRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Permanently deletes the user and all their records. Requires the current password."""
    if not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=400, detail="Password is incorrect")
    audit.record(db, user.id, "account.user_delete", "user", user.id)
    db.commit()
    db.delete(user)
    db.commit()
    return Response(status_code=204)
