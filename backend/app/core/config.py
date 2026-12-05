from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "MONARCH"
    DATABASE_URL: str = "postgresql+psycopg2://postgres:postgres@localhost:5432/monarch"
    SECRET_KEY: str = "dev-only-change-me-use-a-32-byte-random-string"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    AUTH_RATE_LIMIT_PER_MINUTE: int = 10
    AI_PROVIDER: str = "none"
    MARKET_DATA_PROVIDER: str = "none"
    AI_CONSENT_DEFAULT: bool = False

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
