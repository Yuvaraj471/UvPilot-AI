from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

PAYMENT_METHODS = {"cash", "bank_transfer", "card", "upi", "other"}


class PaymentCreate(BaseModel):
    """Validate data when recording a payment."""

    invoice_id: UUID
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    payment_date: date
    payment_method: str
    transaction_reference: str | None = Field(default=None, max_length=100)
    notes: str | None = None

    @field_validator("payment_method")
    @classmethod
    def validate_payment_method(cls, value: str) -> str:
        value = value.strip().lower()

        if value not in PAYMENT_METHODS:
            raise ValueError("Payment method must be cash, bank_transfer, card, upi, or other.")

        return value

    @field_validator("transaction_reference", "notes")
    @classmethod
    def normalize_optional_strings(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class PaymentResponse(BaseModel):
    """Represent a payment returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    invoice_id: UUID
    amount: Decimal
    payment_date: date
    payment_method: str
    transaction_reference: str | None = None
    notes: str | None = None
    created_by: UUID
    created_at: datetime


class PaymentListResponse(BaseModel):
    """Represent a paginated payment list."""

    items: list[PaymentResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)
