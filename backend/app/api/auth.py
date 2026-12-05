from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    create_token, decode_token, get_current_user, hash_password, rate_limit_auth, verify_password,
)
from app.models import Category, User
from app.models.category import DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES
from app.schemas.auth import (
    ChangePasswordRequest, LoginRequest, ProfileUpdate, RefreshRequest, RegisterRequest, TokenResponse, UserOut,
)
from app.services import audit

router = APIRouter(prefix="/api/auth", tags=["auth"])


def user_out(user: User) -> dict:
    return {
        "id": user.id, "email": user.email, "name": user.name, "currency": user.currency,
        "date_format": user.date_format, "preferences": user.preferences or {},
        "created_at": user.created_at.isoformat(),
    }


def _tokens(user: User) -> TokenResponse:
    return TokenResponse(
        access_token=create_token(user.id, user.token_version, "access"),
        refresh_token=create_token(user.id, user.token_version, "refresh"),
    )


@router.post("/register", response_model=TokenResponse, status_code=201, dependencies=[Depends(rate_limit_auth)])
def register(req: RegisterRequest, db: Session = Depends(get_db)):
    email = req.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(status_code=400, detail="Could not create an account with these details")
    user = User(email=email, name=req.name.strip(), password_hash=hash_password(req.password), preferences={})
    db.add(user)
    db.flush()
    for name in DEFAULT_EXPENSE_CATEGORIES:
        db.add(Category(user_id=user.id, name=name, type="expense", is_custom=False))
    for name in DEFAULT_INCOME_CATEGORIES:
        db.add(Category(user_id=user.id, name=name, type="income", is_custom=False))
    audit.record(db, user.id, "auth.register", "user", user.id)
    db.commit()
    return _tokens(user)


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(rate_limit_auth)])
def login(req: LoginRequest, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == req.email.lower()))
    if user is None or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    audit.record(db, user.id, "auth.login", "user", user.id)
    db.commit()
    return _tokens(user)


@router.post("/refresh", response_model=TokenResponse)
def refresh(req: RefreshRequest, db: Session = Depends(get_db)):
    payload = decode_token(req.refresh_token, "refresh")
    user = db.get(User, payload["sub"])
    if user is None or user.token_version != payload.get("ver"):
        raise HTTPException(status_code=401, detail="Session is no longer valid")
    return _tokens(user)


@router.post("/logout", status_code=204)
def logout(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Invalidates every issued token for this user, on every device."""
    user.token_version += 1
    audit.record(db, user.id, "auth.logout_all", "user", user.id)
    db.commit()


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.patch("/me", response_model=UserOut)
def update_me(req: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if req.name is not None:
        user.name = req.name.strip()
    if req.date_format is not None:
        user.date_format = req.date_format
    if req.preferences is not None:
        allowed = {"theme", "notifications", "ai_consent"}
        unknown = set(req.preferences) - allowed
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown preferences: {', '.join(sorted(unknown))}")
        user.preferences = {**(user.preferences or {}), **req.preferences}
    audit.record(db, user.id, "profile.update", "user", user.id, fields=sorted(req.model_dump(exclude_none=True)))
    db.commit()
    db.refresh(user)
    return user_out(user)


@router.post("/change-password", response_model=TokenResponse)
def change_password(req: ChangePasswordRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(req.old_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.password_hash = hash_password(req.new_password)
    user.token_version += 1
    audit.record(db, user.id, "auth.password_change", "user", user.id)
    db.commit()
    return _tokens(user)
