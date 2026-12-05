from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import Investment, InvestmentTransaction, User
from app.schemas.finance import InvestmentIn, InvestmentOut, PriceUpdateIn
from app.services import audit, investments
from app.services.ownership import owned_or_404

router = APIRouter(prefix="/api/investments", tags=["investments"])


@router.get("")
def list_investments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return investments.summary(db, user.id)


@router.post("", response_model=InvestmentOut, status_code=201)
def create_investment(req: InvestmentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = investments.create_holding(db, user, req)
    return investments.figures(inv)


@router.patch("/{inv_id}/price", response_model=InvestmentOut)
def update_price(inv_id: str, req: PriceUpdateIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = investments.update_price(db, user, inv_id, req.current_price)
    return investments.figures(inv)


@router.post("/refresh-prices")
def refresh_prices(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return investments.refresh_prices(db, user)


@router.get("/{inv_id}/history")
def holding_history(inv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    owned_or_404(db, Investment, inv_id, user.id, "Investment")
    rows = db.scalars(select(InvestmentTransaction).where(InvestmentTransaction.investment_id == inv_id)
                      .order_by(InvestmentTransaction.occurred_at)).all()
    return [{"kind": r.kind, "quantity": str(r.quantity), "price": str(r.price), "occurred_at": r.occurred_at} for r in rows]


@router.delete("/{inv_id}", status_code=204)
def delete_investment(inv_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = owned_or_404(db, Investment, inv_id, user.id, "Investment")
    audit.record(db, user.id, "investment.delete", "investment", inv.id)
    db.delete(inv)
    db.commit()
    return Response(status_code=204)
