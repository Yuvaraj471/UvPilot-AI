from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class InvoiceItemCreate(BaseModel):
    """Validate an invoice line item."""

    description: str = Field(min_length=1, max_length=255)
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=3)
    unit_price: Decimal = Field(ge=0, max_digits=12, decimal_places=2)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        value = value.strip()

        if not value:
            raise ValueError("Item description cannot be empty.")

        return value


class InvoiceItemResponse(BaseModel):
    """Represent an invoice line item returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    invoice_id: UUID
    description: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal


class InvoiceCreate(BaseModel):
    """Validate data when creating an invoice."""

    client_id: UUID
    issue_date: date
    due_date: date
    tax_amount: Decimal = Field(
        default=Decimal("0.00"),
        ge=0,
        max_digits=12,
        decimal_places=2,
    )
    currency: str = Field(default="INR", min_length=3, max_length=3)
    notes: str | None = None
    items: list[InvoiceItemCreate] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.due_date < self.issue_date:
            raise ValueError("Due date cannot be earlier than issue date.")

        return self

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("notes")
    @classmethod
    def normalize_notes(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class InvoiceUpdate(BaseModel):
    """Validate partial updates to an invoice."""

    client_id: UUID | None = None
    issue_date: date | None = None
    due_date: date | None = None
    tax_amount: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    notes: str | None = None
    items: list[InvoiceItemCreate] | None = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def validate_dates(self):
        if (
            self.issue_date is not None
            and self.due_date is not None
            and self.due_date < self.issue_date
        ):
            raise ValueError("Due date cannot be earlier than issue date.")

        return self

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is not None:
            return value.strip().upper()

        return value

    @field_validator("notes")
    @classmethod
    def normalize_notes(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class InvoiceResponse(BaseModel):
    """Represent an invoice returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    client_id: UUID
    invoice_number: str
    issue_date: date
    due_date: date
    subtotal: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    amount_paid: Decimal
    currency: str
    status: str
    notes: str | None = None
    created_by: UUID
    created_at: datetime
    updated_at: datetime
    items: list[InvoiceItemResponse] = Field(default_factory=list)


class InvoiceListResponse(BaseModel):
    """Represent a paginated invoice list."""

    items: list[InvoiceResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)
