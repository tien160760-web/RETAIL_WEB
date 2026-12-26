from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.repositories.purchase_orders import branch_choices
from app.schemas.purchasing import BranchChoice, Page, Paging

router = APIRouter(prefix="/procurement", tags=["Procurement"])


@router.get("/branches", response_model=Page[BranchChoice])
def list_procurement_branches(db: DB, actor: Actor, filters: Annotated[Paging, Query()]):
    return branch_choices(db, actor.user_id, filters)
