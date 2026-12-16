from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.db import project_repository as projects

router = APIRouter(prefix="/api/desktop/projects", tags=["desktop projects"])


class ProjectName(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80)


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
