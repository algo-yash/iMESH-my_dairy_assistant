from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.money import positive_money, to_money
from app.core.security import get_current_user
from app.models import Account, FinancialGoal, GoalContribution, User
from app.schemas.finance import GoalIn, GoalMovementIn, GoalMovementOut, GoalOut
from app.services import audit
from app.services.goals import goal_view, move_money
from app.services.ownership import owned_or_404

router = APIRouter(prefix="/api/goals", tags=["goals"])


@router.get("", response_model=list[GoalOut])
def list_goals(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    goals = db.scalars(select(FinancialGoal).where(FinancialGoal.user_id == user.id).order_by(FinancialGoal.target_date)).all()
    return [goal_view(db, g) for g in goals]


@router.post("", response_model=GoalOut, status_code=201)
def create_goal(req: GoalIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if req.account_id:
        owned_or_404(db, Account, req.account_id, user.id, "Account")
    target = positive_money(req.target_amount)
    starting = to_money(req.current_amount)
    if starting < 0:
        raise HTTPException(status_code=422, detail="Starting amount cannot be negative")
    if req.target_date < date.today():
        raise HTTPException(status_code=422, detail="Target date must be in the future")
    goal = FinancialGoal(user_id=user.id, name=req.name.strip(), target_amount=target, current_amount=starting,
                         target_date=req.target_date, account_id=req.account_id, notes=req.notes)
    db.add(goal)
    db.flush()
    if starting > 0:
        db.add(GoalContribution(user_id=user.id, goal_id=goal.id, kind="contribution", amount=starting, note="Starting amount"))
    audit.record(db, user.id, "goal.create", "goal", goal.id)
    db.commit()
    db.refresh(goal)
    return goal_view(db, goal)


@router.get("/{goal_id}/movements", response_model=list[GoalMovementOut])
def goal_movements(goal_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    owned_or_404(db, FinancialGoal, goal_id, user.id, "Goal")
    rows = db.scalars(select(GoalContribution).where(GoalContribution.goal_id == goal_id)
                      .order_by(GoalContribution.occurred_at.desc())).all()
    return [{"id": r.id, "kind": r.kind, "amount": str(r.amount), "note": r.note, "occurred_at": r.occurred_at} for r in rows]


@router.post("/{goal_id}/contribute", response_model=GoalMovementOut, status_code=201)
def contribute(goal_id: str, req: GoalMovementIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = move_money(db, user, goal_id, "contribution", req.amount, req.note)
    return {"id": m.id, "kind": m.kind, "amount": str(m.amount), "note": m.note, "occurred_at": m.occurred_at}


@router.post("/{goal_id}/withdraw", response_model=GoalMovementOut, status_code=201)
def withdraw(goal_id: str, req: GoalMovementIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = move_money(db, user, goal_id, "withdrawal", req.amount, req.note)
    return {"id": m.id, "kind": m.kind, "amount": str(m.amount), "note": m.note, "occurred_at": m.occurred_at}


@router.delete("/{goal_id}", status_code=204)
def delete_goal(goal_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    goal = owned_or_404(db, FinancialGoal, goal_id, user.id, "Goal")
    audit.record(db, user.id, "goal.delete", "goal", goal.id)
    db.delete(goal)
    db.commit()
    return Response(status_code=204)
