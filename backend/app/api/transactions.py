from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, Query, Response
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import User
from app.schemas.finance import TransactionIn, TransactionOut, TransactionPage, TransactionPatch
from app.services import ledger
from app.services.ownership import owned_transaction
from app.services.transaction_queries import query_transactions, transaction_out, transactions_csv

router = APIRouter(prefix="/api/transactions", tags=["transactions"])


def _filters(
    search: str | None = Query(default=None, max_length=100),
    type: str | None = Query(default=None, pattern="^(income|expense|transfer)$"),
    category_id: str | None = None,
    account_id: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    min_amount: str | None = None,
    max_amount: str | None = None,
) -> dict:
    return {
        "search": search, "tx_type": type, "category_id": category_id, "account_id": account_id,
        "date_from": date_from, "date_to": date_to,
        "min_amount": Decimal(min_amount) if min_amount else None,
        "max_amount": Decimal(max_amount) if max_amount else None,
    }


@router.get("", response_model=TransactionPage)
def list_transactions(
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=20, ge=1, le=100),
    sort: str = Query(default="date", pattern="^(date|amount|description|created_at)$"),
    order: str = Query(default="desc", pattern="^(asc|desc)$"),
    filters: dict = Depends(_filters),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return query_transactions(db, user.id, sort=sort, order=order, page=page, per_page=per_page, **filters)


@router.get("/export.csv", response_class=PlainTextResponse)
def export_transactions(filters: dict = Depends(_filters), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    body = transactions_csv(db, user.id, **filters)
    return PlainTextResponse(
        body, media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="monarch-transactions-{date.today().isoformat()}.csv"'},
    )


@router.post("", response_model=TransactionOut, status_code=201)
def create_transaction(
    req: TransactionIn,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key", max_length=64),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tx = ledger.create_transaction(db, user, req, idempotency_key=idempotency_key)
    return transaction_out(db, tx)


@router.get("/{tx_id}", response_model=TransactionOut)
def get_transaction(tx_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return transaction_out(db, owned_transaction(db, user.id, tx_id))


@router.patch("/{tx_id}", response_model=TransactionOut)
def update_transaction(tx_id: str, req: TransactionPatch, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tx = ledger.update_transaction(db, user, tx_id, req.model_dump(exclude_unset=True))
    return transaction_out(db, tx)


@router.delete("/{tx_id}", status_code=204)
def delete_transaction(tx_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ledger.delete_transaction(db, user, tx_id)
    return Response(status_code=204)


@router.post("/{tx_id}/duplicate", response_model=TransactionOut, status_code=201)
def duplicate_transaction(tx_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tx = ledger.duplicate_transaction(db, user, tx_id)
    return transaction_out(db, tx)
