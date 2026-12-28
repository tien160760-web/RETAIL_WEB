from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.schemas.branch_schema import (
    BranchCreateRequest,
    BranchUpdateRequest,
    BranchResponse,
    BranchListResponse,
)
from app.services.branch_service import BranchService


# Branch management router

router = APIRouter(
    prefix="/branches",
    tags=["Branch Management"],
    dependencies=[Depends(require_role("ADMIN"))],
)


# Common dependencies and parameters

Db = Annotated[Session, Depends(get_db)]

BranchId = Annotated[
    int,
    Path(ge=1, le=2147483647),
]

Page = Annotated[
    int,
    Query(ge=1, le=2147483647),
]

PageSize = Annotated[
    int,
    Query(ge=1, le=100),
]

SearchQuery = Annotated[
    str | None,
    Query(max_length=255),
]


# GET /api/v1/branches

@router.get(
    "",
    response_model=BranchListResponse,
    status_code=status.HTTP_200_OK,
    summary="Lấy danh sách chi nhánh",
)
def list_branches(
    db: Db,
    page: Page = 1,
    page_size: PageSize = 20,
    search: SearchQuery = None,
    is_active: bool | None = None,
) -> BranchListResponse:
    return BranchService(db).list_branches(
        page=page,
        page_size=page_size,
        search=search,
        is_active=is_active,
    )


# GET /api/v1/branches/{branch_id}

@router.get(
    "/{branch_id}",
    response_model=BranchResponse,
    status_code=status.HTTP_200_OK,
    summary="Lấy thông tin chi tiết chi nhánh",
)
def get_branch(
    branch_id: BranchId,
    db: Db,
) -> BranchResponse:
    return BranchService(db).get_branch(
        branch_id=branch_id,
    )


# POST /api/v1/branches

@router.post(
    "",
    response_model=BranchResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Tạo chi nhánh mới",
)
def create_branch(
    payload: BranchCreateRequest,
    db: Db,
) -> BranchResponse:
    return BranchService(db).create_branch(
        payload=payload,
    )


# PATCH /api/v1/branches/{branch_id}

@router.patch(
    "/{branch_id}",
    response_model=BranchResponse,
    status_code=status.HTTP_200_OK,
    summary="Cập nhật thông tin và trạng thái chi nhánh",
)
def update_branch(
    branch_id: BranchId,
    payload: BranchUpdateRequest,
    db: Db,
) -> BranchResponse:
    return BranchService(db).update_branch(
        branch_id=branch_id,
        payload=payload,
    )