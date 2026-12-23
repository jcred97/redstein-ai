from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db import canvas_repository as canvas


def ask_canvas(response: Response, workspace: Literal["chat"] = "chat"):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/api/desktop/canvas/documents", tags=["desktop canvas"], dependencies=[Depends(ask_canvas)],
)


class DocumentBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    title: str = Field(min_length=1, max_length=100)
    content: str = Field(max_length=200_000)

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value):
        return value.strip() if isinstance(value, str) else value


class DocumentUpdate(DocumentBody):
    version: int = Field(ge=1)


@router.get("")
def list_documents():
    return {"documents": canvas.list_documents()}


@router.post("")
def create_document(body: DocumentBody):
    return canvas.create_document(body.title, body.content)


@router.get("/{document_id}")
def get_document(document_id: UUID):
    document = canvas.get_document(document_id)
    if document is None:
        raise HTTPException(404, "This document could not be found.")
    return document


@router.patch("/{document_id}")
def update_document(document_id: UUID, body: DocumentUpdate):
    try:
        return canvas.update_document(document_id, body.title, body.content, body.version)
    except canvas.DocumentNotFound as error:
        raise HTTPException(404, str(error)) from None
    except canvas.DocumentConflict as error:
        raise HTTPException(409, str(error)) from None


@router.delete("/{document_id}")
def delete_document(document_id: UUID, version: int = Query(ge=1)):
    try:
        canvas.delete_document(document_id, version)
    except canvas.DocumentNotFound as error:
        raise HTTPException(404, str(error)) from None
    except canvas.DocumentConflict as error:
        raise HTTPException(409, str(error)) from None
    return {"deleted": True}
