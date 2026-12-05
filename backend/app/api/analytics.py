import csv
import io
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import User
from app.services import analytics, cashflow
from app.services.dates import month_bounds

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("")
def analytics_overview(
    days: int = Query(default=30, ge=7, le=366),
    months: int = Query(default=6, ge=1, le=24),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = date.today()
    start = today - timedelta(days=days - 1)
    series = cashflow.daily_series(db, user.id, start, today)
    m_start, m_end = month_bounds(today)
    return {
        "monthly": analytics.monthly_series(db, user.id, months),
        "category_spending": analytics.category_spending(db, user.id, start, today),
        "daily_spending": [{"date": d.isoformat(), "amount": str(e)} for d, (_, e) in series.items()],
        "month_over_month": analytics.month_over_month(db, user.id, today),
        "net_worth_trend": analytics.net_worth_trend(db, user.id, months),
        "window": {"start": start.isoformat(), "end": today.isoformat(), "days": days},
        "notes": {
            "net_worth_trend": "Account balances only. Investments are excluded because no price history is stored yet.",
            "savings_rate": "Null when a month has no income.",
        },
    }


@router.get("/export.csv", response_class=PlainTextResponse)
def export_monthly_report(months: int = Query(default=12, ge=1, le=36), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Month", "Income (INR)", "Expenses net of refunds (INR)", "Net (INR)", "Savings rate (%)"])
    for row in analytics.monthly_series(db, user.id, months):
        writer.writerow([row["month"], row["income"], row["expenses"], row["net"], row["savings_rate"] or "N/A"])
    return PlainTextResponse(buf.getvalue(), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="monarch-monthly-report.csv"'})
