from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

EmploymentType = Literal[
    "full_time",
    "part_time",
    "contract",
    "intern",
]

TeamRole = Literal["owner", "admin", "manager", "staff"]
EditableTeamRole = Literal["admin", "manager", "staff"]


class TeamMemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    email: EmailStr
    role: TeamRole
    is_active: bool
    job_title: str | None
    department: str | None
    phone: str | None
    employment_type: EmploymentType | None
    created_at: datetime
    updated_at: datetime


class TeamMemberListResponse(BaseModel):
    members: list[TeamMemberResponse]
    total: int


class TeamMemberProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    job_title: str | None = Field(default=None, max_length=100)
    department: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=30)
    employment_type: EmploymentType | None = None

    @field_validator("job_title", "department", "phone", mode="before")
    @classmethod
    def normalize_text(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @model_validator(mode="after")
    def validate_non_empty_update(self):
        if not self.model_fields_set:
            raise ValueError("At least one profile field must be provided")
        return self


class TeamMemberRoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: EditableTeamRole
