"""Insight generation.

Default provider is deterministic: each observation is computed from stored records and carries the figures
and method used, so the user can check the arithmetic. An external LLM provider may be added later behind the
same `InsightProvider` protocol, and it is only called when AI_PROVIDER is configured and the user has given
explicit consent in preferences. Recommendations are kept separate from observations and never give
personalised investment instructions.
"""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import Subscription
from app.services import analytics
from app.services.budgets import budget_view
from app.models.records import Budget


@dataclass
class Insight:
    text: str
    method: str
    figures: dict = field(default_factory=dict)


class InsightProvider(Protocol):
    name: str

    def generate(self, db: Session, user_id: str) -> tuple[list[Insight], list[str]]: ...


class DeterministicInsights:
    name = "deterministic"

    def generate(self, db: Session, user_id: str) -> tuple[list[Insight], list[str]]:
        today = date.today()
        observations: list[Insight] = []
        recommendations: list[str] = []

        for row in analytics.month_over_month(db, user_id, today):
            if row["change_pct"] is None:
                continue
            change = Decimal(row["change_pct"])
            if abs(change) >= 15:
                direction = "increased" if change > 0 else "decreased"
                observations.append(Insight(
                    text=f"{row['category']} spending {direction} by {abs(change)}% compared with last month.",
                    method="(this month's net spend - last month's net spend) / last month's net spend x 100 for this category.",
                    figures={"current": row["current"], "previous": row["previous"], "change_pct": row["change_pct"]},
                ))
                if change > 0:
                    recommendations.append(f"Review recent {row['category']} transactions for one-off or recurring charges.")

        series = analytics.monthly_series(db, user_id, 3)
        rates = [Decimal(r["savings_rate"]) for r in series if r["savings_rate"] is not None]
        if rates:
            avg = (sum(rates, Decimal("0")) / len(rates)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
            observations.append(Insight(
                text=f"Your average savings rate over the last {len(rates)} months with income is {avg}%.",
                method="Mean of monthly savings rates, excluding months with zero income.",
                figures={"months_used": len(rates), "average_savings_rate": str(avg)},
            ))

        budgets = db.scalars(select(Budget).where(Budget.user_id == user_id, Budget.period_start <= today,
                                                  Budget.period_end >= today)).all()
        for b in budgets:
            view = budget_view(db, b)
            pct = Decimal(view["utilization_pct"])
            if pct >= 70:
                observations.append(Insight(
                    text=f"You have used {pct}% of the {view['name']} budget this period.",
                    method="spent / budget amount x 100, for the budget's period.",
                    figures={"spent": view["spent"], "budget": view["amount"], "utilization_pct": view["utilization_pct"]},
                ))
                if pct >= 100:
                    recommendations.append(f"Consider adjusting spending in '{view['name']}' or raising its limit.")

        upcoming = db.scalars(select(Subscription).where(
            Subscription.user_id == user_id, Subscription.status == "active",
            Subscription.next_payment_date <= today + timedelta(days=7),
            Subscription.next_payment_date >= today,
        )).all()
        if upcoming:
            observations.append(Insight(
                text=f"You have {len(upcoming)} recurring payment(s) due in the next 7 days.",
                method="Active subscriptions with next payment date between today and today + 7 days.",
                figures={"count": len(upcoming)},
            ))

        if not observations:
            observations.append(Insight(
                text="There is not enough recorded activity yet to produce observations.",
                method="Insights need at least one month of transactions, budgets or subscriptions.",
            ))
        return observations, recommendations


def get_provider() -> InsightProvider:
    return DeterministicInsights()


def insights_for(db: Session, user) -> dict:
    provider = get_provider()
    observations, recommendations = provider.generate(db, user.id)
    ai_available = settings.AI_PROVIDER != "none"
    ai_consent = bool((user.preferences or {}).get("ai_consent", False))
    return {
        "provider": provider.name,
        "observations": [
            {"text": o.text, "method": o.method, "figures": o.figures} for o in observations
        ],
        "recommendations": recommendations,
        "disclaimer": "Observations are calculated from your recorded data. Recommendations are general, not personal investment advice.",
        "external_ai": {"configured": ai_available, "consented": ai_consent, "used": False},
    }
