from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.money import ZERO, to_money
from app.models import Investment, InvestmentTransaction
from app.services import audit
from app.services.market_data import get_provider
from app.services.ownership import owned_or_404


def figures(inv: Investment) -> dict:
    qty = Decimal(inv.quantity)
    invested = to_money(qty * Decimal(inv.avg_purchase_price))
    current = to_money(qty * Decimal(inv.current_price))
    pnl = to_money(current - invested)
    pct = (pnl / invested * 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if invested > 0 else ZERO
    return {
        "id": inv.id,
        "asset_name": inv.asset_name,
        "ticker": inv.ticker,
        "asset_class": inv.asset_class,
        "quantity": str(qty.normalize()) if qty else "0",
        "avg_purchase_price": str(Decimal(inv.avg_purchase_price)),
        "current_price": str(Decimal(inv.current_price)),
        "price_source": inv.price_source,
        "price_updated_at": inv.price_updated_at,
        "purchase_date": inv.purchase_date,
        "invested_value": str(invested),
        "current_value": str(current),
        "unrealized_pnl": str(pnl),
        "pnl_percentage": str(pct),
        "created_at": inv.created_at,
    }


def create_holding(db: Session, user, data) -> Investment:
    qty = Decimal(data.quantity)
    if qty <= 0:
        raise HTTPException(status_code=422, detail="Quantity must be greater than zero")
    avg = Decimal(data.avg_purchase_price)
    if avg <= 0:
        raise HTTPException(status_code=422, detail="Average purchase price must be greater than zero")
    current = Decimal(data.current_price)
    if current < 0:
        raise HTTPException(status_code=422, detail="Current price cannot be negative")
    now = datetime.now(timezone.utc)
    inv = Investment(
        user_id=user.id, asset_name=data.asset_name, ticker=(data.ticker or None), asset_class=data.asset_class,
        quantity=qty, avg_purchase_price=avg, current_price=current, price_source="manual",
        price_updated_at=now, purchase_date=data.purchase_date,
    )
    db.add(inv)
    db.flush()
    db.add(InvestmentTransaction(user_id=user.id, investment_id=inv.id, kind="buy", quantity=qty, price=avg, occurred_at=now))
    audit.record(db, user.id, "investment.create", "investment", inv.id)
    db.commit()
    db.refresh(inv)
    return inv


def update_price(db: Session, user, inv_id: str, price_raw: str) -> Investment:
    price = Decimal(str(price_raw))
    if price < 0 or not price.is_finite():
        raise HTTPException(status_code=422, detail="Price must be a non-negative number")
    inv = owned_or_404(db, Investment, inv_id, user.id, "Investment")
    now = datetime.now(timezone.utc)
    inv.current_price = price.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    inv.price_source = "manual"
    inv.price_updated_at = now
    db.add(InvestmentTransaction(user_id=user.id, investment_id=inv.id, kind="price_update",
                                 quantity=inv.quantity, price=inv.current_price, occurred_at=now))
    audit.record(db, user.id, "investment.price_update", "investment", inv.id)
    db.commit()
    db.refresh(inv)
    return inv


def refresh_prices(db: Session, user) -> dict:
    """Queries the configured provider for tickers. With no provider configured, nothing is changed."""
    provider = get_provider()
    if provider.name == "none":
        return {"provider": "none", "updated": 0, "message": "No market data provider is configured. Prices are as entered manually."}
    updated = 0
    holdings = db.scalars(select(Investment).where(Investment.user_id == user.id, Investment.ticker.is_not(None))).all()
    for inv in holdings:
        quote = provider.quote(inv.ticker)
        if quote is None:
            continue
        inv.current_price = quote.price
        inv.price_source = quote.source
        inv.price_updated_at = quote.as_of
        db.add(InvestmentTransaction(user_id=user.id, investment_id=inv.id, kind="price_update",
                                     quantity=inv.quantity, price=quote.price, occurred_at=quote.as_of))
        updated += 1
    db.commit()
    return {"provider": provider.name, "updated": updated, "message": f"Updated {updated} holdings"}


def summary(db: Session, user_id: str) -> dict:
    items = [figures(i) for i in db.scalars(select(Investment).where(Investment.user_id == user_id).order_by(Investment.asset_name)).all()]
    invested = sum((Decimal(i["invested_value"]) for i in items), ZERO)
    current = sum((Decimal(i["current_value"]) for i in items), ZERO)
    pnl = current - invested
    pct = (pnl / invested * 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if invested > 0 else ZERO
    return {
        "holdings": items,
        "portfolio_value": str(to_money(current)),
        "total_invested": str(to_money(invested)),
        "unrealized_pnl": str(to_money(pnl)),
        "pnl_percentage": str(pct),
    }
