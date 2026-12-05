from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import User
from app.services.insights import insights_for

router = APIRouter(prefix="/api/insights", tags=["insights"])


@router.get("")
def insights(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return insights_for(db, user)
