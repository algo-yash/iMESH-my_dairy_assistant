import pytest
from pydantic import ValidationError

from app.schemas.auth import LoginRequest
from app.services.demo import DEMO_EMAIL


def test_demo_email_passes_login_validation():
    # Regression: a .local domain is rejected as special-use, which made the demo account unusable.
    LoginRequest(email=DEMO_EMAIL, password="x")


def test_special_use_domains_are_rejected_by_login_validation():
    with pytest.raises(ValidationError):
        LoginRequest(email="someone@monarch.local", password="x")
