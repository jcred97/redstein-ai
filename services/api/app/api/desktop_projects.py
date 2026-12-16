from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.ai.attachments import Attachment
from app.db import project_repository as projects

router = APIRouter(prefix="/api/desktop/projects", tags=["desktop projects"])


class ProjectName(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80)


class ProjectInstructions(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    instructions: str = Field(max_length=4000)


class ProjectFiles(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    attachments: list[Attachment] = Field(min_length=1)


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
def list_projects():
    return {"projects": projects.list_projects()}


def _save(name: str, project_id: UUID | None = None):
    try:
        return projects.save_project(name, project_id)
    except projects.DuplicateProject as error:
        raise HTTPException(409, str(error)) from None
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("")
def create_project(project: ProjectName):
    return _save(project.name)


@router.patch("/{project_id}")
def rename_project(project_id: UUID, project: ProjectName):
    return _save(project.name, project_id)


@router.delete("/{project_id}")
def delete_project(project_id: UUID):
    try:
        projects.delete_project(project_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    return {"deleted": True}


@router.get("/{project_id}/context")
def project_context(project_id: UUID, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_context(project_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.patch("/{project_id}/context")
def update_context(project_id: UUID, body: ProjectInstructions):
    try:
        return projects.save_instructions(project_id, body.instructions)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{project_id}/context/files")
def add_project_files(project_id: UUID, body: ProjectFiles):
    try:
        return projects.add_files(project_id, body.attachments)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None


@router.get("/{project_id}/context/files/{file_id}")
def project_file(project_id: UUID, file_id: UUID, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_file(project_id, file_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.delete("/{project_id}/context/files/{file_id}")
def delete_project_file(project_id: UUID, file_id: UUID):
    try:
        return projects.delete_file(project_id, file_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{project_id}/documents")
def list_documents(project_id: UUID, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return {"documents": projects.list_documents(project_id)}
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{project_id}/documents")
def create_document(project_id: UUID, body: DocumentBody):
    try:
        return projects.create_document(project_id, body.title, body.content)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{project_id}/documents/{document_id}")
def get_document(project_id: UUID, document_id: UUID, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_document(project_id, document_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.patch("/{project_id}/documents/{document_id}")
def update_document(project_id: UUID, document_id: UUID, body: DocumentUpdate):
    try:
        return projects.update_document(project_id, document_id, body.title, body.content, body.version)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except projects.DocumentConflict as error:
        raise HTTPException(409, str(error)) from None


@router.delete("/{project_id}/documents/{document_id}")
def delete_document(project_id: UUID, document_id: UUID, version: int = Query(ge=1)):
    try:
        projects.delete_document(project_id, document_id, version)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except projects.DocumentConflict as error:
        raise HTTPException(409, str(error)) from None
    return {"deleted": True}
