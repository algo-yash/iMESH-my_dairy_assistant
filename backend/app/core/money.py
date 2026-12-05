from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from fastapi import HTTPException

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
MAX_AMOUNT = Decimal("9999999999999.99")


def to_money(value) -> Decimal:
    """Parse user or database input into a 2dp Decimal. Never goes through float."""
    if isinstance(value, Decimal):
        d = value
    else:
        try:
            d = Decimal(str(value).strip())
        except (InvalidOperation, ValueError):
            raise HTTPException(status_code=422, detail=f"Invalid amount: {value}")
    if not d.is_finite():
        raise HTTPException(status_code=422, detail="Amount must be finite")
    return d.quantize(CENT, rounding=ROUND_HALF_UP)


def positive_money(value) -> Decimal:
    d = to_money(value)
    if d <= ZERO:
        raise HTTPException(status_code=422, detail="Amount must be greater than zero")
    if d > MAX_AMOUNT:
        raise HTTPException(status_code=422, detail="Amount is too large")
    return d


def money_str(value) -> str:
    return str(to_money(value if value is not None else ZERO))
