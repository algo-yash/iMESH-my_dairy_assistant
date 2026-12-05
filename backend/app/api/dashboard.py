from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import User
from app.services.dashboard import build_dashboard

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("")
def dashboard(
    days: int = Query(default=30, ge=7, le=366, description="Cash flow window: 7, 30, 90 days, or 6-12 months"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return build_dashboard(db, user, days)
