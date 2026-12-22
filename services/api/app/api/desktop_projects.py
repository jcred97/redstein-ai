import re
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.ai.attachments import Attachment
from app.db import project_repository as projects

router = APIRouter(prefix="/api/desktop/projects", tags=["desktop projects"])


class ProjectName(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class ProjectPin(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    pinned: bool


class ProjectSection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    section: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None


SourceFolders = list[Annotated[str, Field(max_length=32767)]]


class RepositorySelection(ProjectName):
    logo: str | None = Field(
        default=None,
        pattern=r"^(icon:[a-z-]{1,32}:(gray|red|orange|yellow|green|blue|purple|pink)|emoji:[a-z-]{1,32})$",
    )
    paths: SourceFolders

    @field_validator("paths")
    @classmethod
    def local_folders(cls, paths: list[str]) -> list[str]:
        if len({path.casefold() for path in paths}) != len(paths):
            raise ValueError("Choose each folder only once.")
        for path in paths:
            cls.validate_folder(path)
        return paths

    @staticmethod
    def validate_folder(value: str):
        if not re.match(r"^[A-Za-z]:\\", value):
            raise ValueError("Choose an absolute Windows drive path.")
        for part in value[3:].split("\\"):
            if not part or part.endswith((".", " ")) or re.search(r'[<>:"/|?*\x00-\x1f]', part):
                raise ValueError("Choose a valid folder below the drive root.")
            name = part.split(".", 1)[0].rstrip().upper()
            if re.fullmatch(r"CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]", name):
                raise ValueError("Choose a folder without reserved device names.")


class ProjectCreate(RepositorySelection):
    paths: SourceFolders = Field(default_factory=list)


class RepositoryTrust(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    sources: SourceFolders = Field(min_length=1)
    folders: list[Annotated[str, Field(max_length=100, pattern=r"^[0-9]+:[0-9]+:-?[0-9]+$")]]
    connection: Literal["chatgpt", "openai-api", "ollama", "ollama-uncensored"]
    accountKey: str | None

    @model_validator(mode="after")
    def check_scope(self):
        RepositorySelection.local_folders(self.sources)
        if len(self.folders) != len(self.sources):
            raise ValueError("Each source must have a folder identity.")
        if self.connection == "chatgpt":
            if not self.accountKey or str(UUID(self.accountKey)) != self.accountKey.lower():
                raise ValueError("Choose a ChatGPT account.")
        elif self.connection == "openai-api":
            if not re.fullmatch(r"[a-f0-9]{64}", self.accountKey or ""):
                raise ValueError("Choose an OpenAI connection.")
        elif self.accountKey is not None:
            raise ValueError("Local access cannot use a cloud account.")
        return self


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
def list_projects(workspace: projects.Workspace = "chat"):
    return {"projects": projects.list_projects(workspace=workspace)}


def _save(
    name: str, workspace: projects.Workspace, project_id: UUID | None = None, *,
    logo: str | None = None, paths: list[str] | None = None,
):
    try:
        return projects.save_project(name, project_id, workspace=workspace, logo=logo, paths=paths)
    except projects.DuplicateProject as error:
        raise HTTPException(409, str(error)) from None
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("")
def create_project(project: ProjectCreate, workspace: projects.Workspace = "chat"):
    if workspace != "coding" and project.model_fields_set & {"logo", "paths"}:
        raise HTTPException(422, "Project logos and source folders are only available in Coding.")
    return _save(project.name, workspace, logo=project.logo, paths=project.paths or None)


@router.patch("/{project_id}")
def rename_project(project_id: UUID, project: ProjectName, workspace: projects.Workspace = "chat"):
    return _save(project.name, workspace, project_id)


@router.delete("/{project_id}")
def delete_project(project_id: UUID, workspace: projects.Workspace = "chat"):
    try:
        projects.delete_project(project_id, workspace=workspace)
    except projects.ProjectInUse as error:
        raise HTTPException(409, str(error)) from None
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    return {"deleted": True}


@router.patch("/{project_id}/organization")
def organize_project(project_id: UUID, workspace: Literal["coding"], body: ProjectPin | ProjectSection):
    try:
        return projects.organize_project(project_id, **body.model_dump())
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{project_id}/archive-chats")
def archive_project_chats(project_id: UUID, workspace: Literal["coding"]):
    try:
        return {"archivedIds": projects.archive_project_chats(project_id)}
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{project_id}/repository")
def get_repository(project_id: UUID, workspace: Literal["coding"], response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_repository(project_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.put("/{project_id}/repository")
def set_repository(project_id: UUID, workspace: Literal["coding"], body: RepositorySelection, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.set_repository(project_id, **body.model_dump(exclude_unset=True))
    except projects.DuplicateProject as error:
        raise HTTPException(409, str(error)) from None
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{project_id}/repository/api-identity")
def repository_api_identity(project_id: UUID, workspace: Literal["coding"], response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.repository_api_identity(project_id)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except ValueError as error:
        raise HTTPException(409, str(error)) from None


@router.get("/{project_id}/repository/trust")
def get_repository_trust(project_id: UUID, workspace: Literal["coding"], response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return {"trust": projects.get_repository_trust(project_id)}
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.put("/{project_id}/repository/trust")
def set_repository_trust(project_id: UUID, workspace: Literal["coding"], body: RepositoryTrust, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        projects.set_repository_trust(project_id, body.model_dump())
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except ValueError as error:
        raise HTTPException(409, str(error)) from None
    return {"trust": body}


@router.delete("/{project_id}/repository/trust")
def revoke_repository_trust(project_id: UUID, workspace: Literal["coding"], response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        projects.set_repository_trust(project_id, None)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    return {"trust": None}


@router.get("/{project_id}/context")
def project_context(project_id: UUID, response: Response, workspace: projects.Workspace = "chat"):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_context(project_id, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.patch("/{project_id}/context")
def update_context(
    project_id: UUID, body: ProjectInstructions, workspace: projects.Workspace = "chat",
):
    try:
        return projects.save_instructions(project_id, body.instructions, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{project_id}/context/files")
def add_project_files(project_id: UUID, body: ProjectFiles, workspace: projects.Workspace = "chat"):
    try:
        return projects.add_files(project_id, body.attachments, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None


@router.get("/{project_id}/context/files/{file_id}")
def project_file(
    project_id: UUID, file_id: UUID, response: Response, workspace: projects.Workspace = "chat",
):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_file(project_id, file_id, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.delete("/{project_id}/context/files/{file_id}")
def delete_project_file(project_id: UUID, file_id: UUID, workspace: projects.Workspace = "chat"):
    try:
        return projects.delete_file(project_id, file_id, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{project_id}/documents")
def list_documents(project_id: UUID, response: Response, workspace: projects.Workspace = "chat"):
    response.headers["Cache-Control"] = "no-store"
    try:
        return {"documents": projects.list_documents(project_id, workspace=workspace)}
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{project_id}/documents")
def create_document(project_id: UUID, body: DocumentBody, workspace: projects.Workspace = "chat"):
    try:
        return projects.create_document(project_id, body.title, body.content, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{project_id}/documents/{document_id}")
def get_document(
    project_id: UUID, document_id: UUID, response: Response, workspace: projects.Workspace = "chat",
):
    response.headers["Cache-Control"] = "no-store"
    try:
        return projects.get_document(project_id, document_id, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.patch("/{project_id}/documents/{document_id}")
def update_document(
    project_id: UUID, document_id: UUID, body: DocumentUpdate, workspace: projects.Workspace = "chat",
):
    try:
        return projects.update_document(
            project_id, document_id, body.title, body.content, body.version, workspace=workspace,
        )
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except projects.DocumentConflict as error:
        raise HTTPException(409, str(error)) from None


@router.delete("/{project_id}/documents/{document_id}")
def delete_document(
    project_id: UUID, document_id: UUID, version: int = Query(ge=1),
    workspace: projects.Workspace = "chat",
):
    try:
        projects.delete_document(project_id, document_id, version, workspace=workspace)
    except projects.ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except projects.DocumentConflict as error:
        raise HTTPException(409, str(error)) from None
    return {"deleted": True}
