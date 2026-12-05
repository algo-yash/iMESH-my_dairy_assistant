from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.money import ZERO, positive_money, to_money
from app.core.security import get_current_user
from app.models import Subscription, User
from app.schemas.finance import SubscriptionIn, SubscriptionOut
from app.services import audit
from app.services.ownership import owned_account, owned_category, owned_or_404
from app.services.subscriptions import mark_paid, subscription_view, monthly_equivalent
from app.services.transaction_queries import transaction_out

router = APIRouter(prefix="/api/subscriptions", tags=["subscriptions"])


def _validate(db: Session, user: User, req: SubscriptionIn) -> None:
    owned_account(db, user.id, req.account_id)
    if req.category_id:
        owned_category(db, user.id, req.category_id, "expense")


@router.get("")
def list_subscriptions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    subs = db.scalars(select(Subscription).where(Subscription.user_id == user.id).order_by(Subscription.next_payment_date)).all()
    items = [subscription_view(db, s) for s in subs]
    active = [s for s in subs if s.status == "active"]
    monthly = sum((monthly_equivalent(Decimal(s.amount), s.frequency) for s in active), ZERO)
    return {
        "items": items,
        "active_count": len(active),
        "monthly_total": str(to_money(monthly)),
        "annual_total": str(to_money(monthly * 12)),
    }


@router.get("/upcoming")
def upcoming(days: int = Query(default=30, ge=1, le=365), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    today = date.today()
    subs = db.scalars(select(Subscription).where(
        Subscription.user_id == user.id, Subscription.status == "active",
        Subscription.next_payment_date <= today + timedelta(days=days),
    ).order_by(Subscription.next_payment_date)).all()
    return [subscription_view(db, s) for s in subs]


@router.post("", response_model=SubscriptionOut, status_code=201)
def create_subscription(req: SubscriptionIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _validate(db, user, req)
    sub = Subscription(
        user_id=user.id, name=req.name.strip(), amount=positive_money(req.amount), frequency=req.frequency,
        next_payment_date=req.next_payment_date, category_id=req.category_id or None, account_id=req.account_id,
    )
    db.add(sub)
    db.flush()
    audit.record(db, user.id, "subscription.create", "subscription", sub.id)
    db.commit()
    db.refresh(sub)
    return subscription_view(db, sub)


@router.put("/{sub_id}", response_model=SubscriptionOut)
def update_subscription(sub_id: str, req: SubscriptionIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sub = owned_or_404(db, Subscription, sub_id, user.id, "Subscription")
    _validate(db, user, req)
    sub.name = req.name.strip()
    sub.amount = positive_money(req.amount)
    sub.frequency = req.frequency
    sub.next_payment_date = req.next_payment_date
    sub.category_id = req.category_id or None
    sub.account_id = req.account_id
    audit.record(db, user.id, "subscription.update", "subscription", sub.id)
    db.commit()
    db.refresh(sub)
    return subscription_view(db, sub)


@router.post("/{sub_id}/status", response_model=SubscriptionOut)
def set_status(sub_id: str, status: str = Query(pattern="^(active|paused|cancelled)$"),
               user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sub = owned_or_404(db, Subscription, sub_id, user.id, "Subscription")
    sub.status = status
    audit.record(db, user.id, "subscription.status", "subscription", sub.id, status=status)
    db.commit()
    db.refresh(sub)
    return subscription_view(db, sub)


class MarkPaidIn(BaseModel):
    due_date: date


@router.post("/{sub_id}/mark-paid", status_code=201)
def pay(sub_id: str, req: MarkPaidIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sub, tx = mark_paid(db, user, sub_id, req.due_date)
    return {"subscription": subscription_view(db, sub), "transaction": transaction_out(db, tx)}


@router.delete("/{sub_id}", status_code=204)
def delete_subscription(sub_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sub = owned_or_404(db, Subscription, sub_id, user.id, "Subscription")
    audit.record(db, user.id, "subscription.delete", "subscription", sub.id)
    db.delete(sub)
    db.commit()
    return Response(status_code=204)
