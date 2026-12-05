from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import accounts, analytics, auth, budgets, categories, dashboard, goals, insights, investments
from app.api import notifications, settings, subscriptions, transactions
from app.core.config import settings as app_settings

app = FastAPI(
    title="MONARCH API",
    version="1.0.0",
    description="Personal finance command centre. All amounts are strings in INR with two decimal places.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=app_settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)

for router in (
    auth.router, dashboard.router, transactions.router, accounts.router, categories.router, budgets.router,
    investments.router, analytics.router, goals.router, subscriptions.router, notifications.router,
    settings.router, insights.router,
):
    app.include_router(router)


@app.get("/api/health", tags=["system"])
def health():
    return {"status": "ok"}
