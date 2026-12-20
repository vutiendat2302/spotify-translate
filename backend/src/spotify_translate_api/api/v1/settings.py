from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from spotify_translate_ai.schemas import TargetLanguage
from spotify_translate_api.modules.auth import get_current_user
from spotify_translate_db import User, UserSettings, get_db

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


class UserSettingsOut(BaseModel):
    target_language: TargetLanguage
    show_pinyin: bool
    show_translation: bool
    updated_at: datetime


class UpdateUserSettingsRequest(BaseModel):
    target_language: TargetLanguage
    show_pinyin: bool
    show_translation: bool


def _get_or_create_settings(db: Session, user: User) -> UserSettings:
    row = db.get(UserSettings, user.id)
    if row is None:
        row = UserSettings(
            user_id=user.id,
            target_language="vi",
            show_pinyin=True,
            show_translation=True,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=UserSettingsOut)
def get_user_settings(db: DbSession, user: CurrentUser) -> UserSettingsOut:
    row = _get_or_create_settings(db, user)
    lang: TargetLanguage = (
        row.target_language if row.target_language in ("vi", "en", "zh") else "vi"
    )
    return UserSettingsOut(
        target_language=lang,
        show_pinyin=row.show_pinyin,
        show_translation=row.show_translation,
        updated_at=row.updated_at,
    )


@router.put("", response_model=UserSettingsOut)
def update_user_settings(
    payload: UpdateUserSettingsRequest,
    db: DbSession,
    user: CurrentUser,
) -> UserSettingsOut:
    row = _get_or_create_settings(db, user)
    row.target_language = payload.target_language
    row.show_pinyin = payload.show_pinyin
    row.show_translation = payload.show_translation
    db.commit()
    db.refresh(row)
    return UserSettingsOut(
        target_language=payload.target_language,
        show_pinyin=row.show_pinyin,
        show_translation=row.show_translation,
        updated_at=row.updated_at,
    )
