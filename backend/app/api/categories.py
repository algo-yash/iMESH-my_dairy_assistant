from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import Category, Transaction, User
from app.models.records import Budget
from app.schemas.finance import CategoryIn, CategoryOut
from app.services import audit
from app.services.ownership import owned_or_404

router = APIRouter(prefix="/api/categories", tags=["categories"])


@router.get("", response_model=list[CategoryOut])
def list_categories(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(Category).where(Category.user_id == user.id).order_by(Category.type, Category.name)).all()


@router.post("", response_model=CategoryOut, status_code=201)
def create_category(req: CategoryIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cat = Category(user_id=user.id, name=req.name.strip(), type=req.type, color=req.color, is_custom=True)
    db.add(cat)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A category with this name already exists")
    audit.record(db, user.id, "category.create", "category", cat.id)
    db.commit()
    db.refresh(cat)
    return cat


@router.delete("/{category_id}", status_code=204)
def delete_category(category_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cat = owned_or_404(db, Category, category_id, user.id, "Category")
    if not cat.is_custom:
        raise HTTPException(status_code=409, detail="Default categories cannot be deleted")
    in_use = db.scalar(select(func.count()).select_from(Transaction).where(Transaction.category_id == cat.id))
    budgeted = db.scalar(select(func.count()).select_from(Budget).where(Budget.category_id == cat.id))
    if in_use or budgeted:
        raise HTTPException(status_code=409, detail="This category is used by transactions or budgets")
    audit.record(db, user.id, "category.delete", "category", cat.id)
    db.delete(cat)
    db.commit()
    return Response(status_code=204)
