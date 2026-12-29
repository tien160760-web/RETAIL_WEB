from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.models import User

DB = Annotated[Session, Depends(get_db)]
Actor = Annotated[User, Depends(get_current_user)]
