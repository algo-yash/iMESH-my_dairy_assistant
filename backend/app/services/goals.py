"""Goal rules. Goal money is an earmark of existing balances: it never changes account balances or net worth."""
from datetime import date, timedelta
from decimal import ROUND_CEILING, Decimal, ROUND_HALF_UP

from fastapi import HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.money import ZERO, positive_money, to_money
from app.models import FinancialGoal, GoalContribution
from app.services import audit
from app.services.dates import add_months
from app.services.ownership import owned_or_404


def months_until(target: date, today: date) -> int:
    months = (target.year - today.year) * 12 + (target.month - today.month)
    return max(1, months + (1 if target.day >= today.day else 0))


def goal_view(db: Session, goal: FinancialGoal) -> dict:
    target = Decimal(goal.target_amount)
    current = Decimal(goal.current_amount)
    remaining = max(to_money(target - current), ZERO)
    today = date.today()
    progress = (current / target * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) if target else ZERO
    monthly_required = ZERO
    if remaining > 0:
        monthly_required = (remaining / months_until(goal.target_date, today)).quantize(Decimal("0.01"), rounding=ROUND_CEILING)

    estimated = None
    if remaining == 0:
        estimated = today
    else:
        window_start = today - timedelta(days=90)
        net_recent = db.scalar(
            select(func.coalesce(func.sum(
                case((GoalContribution.kind == "contribution", GoalContribution.amount), else_=-GoalContribution.amount)
            ), 0)).where(GoalContribution.goal_id == goal.id, func.date(GoalContribution.occurred_at) >= window_start)
        )
        monthly_pace = Decimal(net_recent) / Decimal(3)
        if monthly_pace > 0:
            months_needed = int((remaining / monthly_pace).to_integral_value(rounding=ROUND_CEILING))
            estimated = add_months(today, months_needed)

    return {
        "id": goal.id,
        "name": goal.name,
        "target_amount": str(to_money(target)),
        "current_amount": str(to_money(current)),
        "target_date": goal.target_date,
        "account_id": goal.account_id,
        "notes": goal.notes,
        "progress_percentage": str(min(progress, Decimal("100.0"))),
        "remaining_amount": str(remaining),
        "monthly_required": str(to_money(monthly_required)),
        "estimated_completion_date": estimated,
        "created_at": goal.created_at,
    }


def move_money(db: Session, user, goal_id: str, kind: str, amount_raw: str, note: str | None) -> GoalContribution:
    amount = positive_money(amount_raw)
    goal = owned_or_404(db, FinancialGoal, goal_id, user.id, "Goal")
    db.execute(select(FinancialGoal.id).where(FinancialGoal.id == goal.id).with_for_update())
    db.refresh(goal)
    if kind == "withdrawal":
        if amount > Decimal(goal.current_amount):
            raise HTTPException(status_code=422, detail="Withdrawal exceeds the amount saved for this goal")
        goal.current_amount = to_money(Decimal(goal.current_amount) - amount)
    else:
        goal.current_amount = to_money(Decimal(goal.current_amount) + amount)
    movement = GoalContribution(user_id=user.id, goal_id=goal.id, kind=kind, amount=amount, note=note)
    db.add(movement)
    audit.record(db, user.id, f"goal.{kind}", "goal", goal.id, amount=str(amount))
    db.commit()
    db.refresh(movement)
    return movement
