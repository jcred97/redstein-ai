from datetime import date
from typing import Annotated

from fastapi import APIRouter, Header, Response
from pydantic import UUID4, BaseModel, ConfigDict, Field, field_validator

from app.db import profile_repository


router = APIRouter(prefix="/api/desktop/profile", tags=["desktop profile"])
ProfileId = Annotated[UUID4, Header(alias="X-Redstein-Profile")]


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    fullName: str = Field(max_length=200)
    preferredName: str = Field(max_length=200)
    birthday: str = Field(max_length=10)
    occupation: str = Field(max_length=200)
    country: str = Field(max_length=200)
    timeZone: str = Field(max_length=200)
    language: str = Field(max_length=200)
    about: str = Field(max_length=4000)

    @field_validator("birthday")
    @classmethod
    def validate_birthday(cls, value: str) -> str:
        if value and date.fromisoformat(value).isoformat() != value:
            raise ValueError("Use YYYY-MM-DD for the birthday.")
        return value


@router.get("")
def get_profile(profile_id: ProfileId, response: Response) -> Profile:
    response.headers["Cache-Control"] = "no-store"
    fields = profile_repository.get_profile(profile_id)
    if fields is None:
        fields = {name: "" for name in Profile.model_fields}
    return Profile(**fields)


@router.put("")
def save_profile(profile_id: ProfileId, body: Profile, response: Response) -> Profile:
    response.headers["Cache-Control"] = "no-store"
    profile_repository.save_profile(profile_id, body.model_dump())
    return body
