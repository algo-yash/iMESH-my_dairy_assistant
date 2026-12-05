from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.money import positive_money
from app.core.security import get_current_user
from app.models import User
from app.models.records import Budget
from app.schemas.finance import BudgetIn, BudgetOut
from app.services import audit
from app.services.budgets import budget_view, evaluate_alerts
from app.services.ownership import owned_category, owned_or_404

router = APIRouter(prefix="/api/budgets", tags=["budgets"])


def _validate(db: Session, user: User, data) -> None:
    if data.period_end < data.period_start:
        raise HTTPException(status_code=422, detail="Period end must be on or after period start")
    if data.category_id:
        owned_category(db, user.id, data.category_id, "expense")


@router.get("", response_model=list[BudgetOut])
def list_budgets(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    budgets = db.scalars(select(Budget).where(Budget.user_id == user.id).order_by(Budget.period_start.desc(), Budget.name)).all()
    return [budget_view(db, b) for b in budgets]


@router.post("", response_model=BudgetOut, status_code=201)
def create_budget(req: BudgetIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _validate(db, user, req)
    budget = Budget(
        user_id=user.id, name=req.name.strip(), category_id=req.category_id or None,
        amount=positive_money(req.amount), period_start=req.period_start, period_end=req.period_end,
        alert_thresholds=req.alert_thresholds,
    )
    db.add(budget)
    db.flush()
    audit.record(db, user.id, "budget.create", "budget", budget.id)
    db.commit()
    db.refresh(budget)
    evaluate_alerts(db, user.id, budget.period_start)
    return budget_view(db, budget)


@router.put("/{budget_id}", response_model=BudgetOut)
def update_budget(budget_id: str, req: BudgetIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    budget = owned_or_404(db, Budget, budget_id, user.id, "Budget")
    _validate(db, user, req)
    budget.name = req.name.strip()
    budget.category_id = req.category_id or None
    budget.amount = positive_money(req.amount)
    budget.period_start = req.period_start
    budget.period_end = req.period_end
    budget.alert_thresholds = req.alert_thresholds
    audit.record(db, user.id, "budget.update", "budget", budget.id)
    db.commit()
    db.refresh(budget)
    return budget_view(db, budget)


@router.delete("/{budget_id}", status_code=204)
def delete_budget(budget_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    budget = owned_or_404(db, Budget, budget_id, user.id, "Budget")
    audit.record(db, user.id, "budget.delete", "budget", budget.id)
    db.delete(budget)
    db.commit()
    return Response(status_code=204)
