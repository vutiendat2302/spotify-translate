from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from spotify_translate_api import __version__
from spotify_translate_db import check_database_connection

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    database: Literal["up", "down"]


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    db_up = check_database_connection()
    return HealthResponse(
        status="ok",
        service="spotify-translate-api",
        version=__version__,
        database="up" if db_up else "down",
    )
