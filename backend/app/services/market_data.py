"""Market-data provider abstraction.

No provider is configured by default, so prices stay as entered by the user. A real provider implements
`quote(ticker)` and returns None when it has no price. Stale or missing quotes are never filled with
simulated values.
"""
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Protocol

from app.core.config import settings


@dataclass(frozen=True)
class Quote:
    price: Decimal
    currency: str
    as_of: datetime
    source: str


class MarketDataProvider(Protocol):
    name: str

    def quote(self, ticker: str) -> Quote | None: ...


class NoProvider:
    name = "none"

    def quote(self, ticker: str) -> Quote | None:
        return None


def get_provider() -> MarketDataProvider:
    if settings.MARKET_DATA_PROVIDER == "none":
        return NoProvider()
    raise RuntimeError(f"Unknown market data provider: {settings.MARKET_DATA_PROVIDER}")
