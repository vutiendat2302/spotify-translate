import hashlib
import secrets
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from spotify_translate_api.config import get_settings
from spotify_translate_db import User, get_db

DEFAULT_DEV_TOKENS = {"", "change_me_personal_access_token"}


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _extract_token(authorization: str | None, x_access_token: str | None) -> str | None:
    if x_access_token:
        return x_access_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


def get_or_create_owner_user(db: Session, token_seed: str) -> User:
    stmt = select(User).where(User.username == "owner")
    user = db.scalar(stmt)
    if user is not None:
        return user

    user = User(username="owner", token_hash=_hash_token(token_seed or "local-dev"))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def get_current_user(
    db: Annotated[Session, Depends(get_db)],
    authorization: Annotated[str | None, Header()] = None,
    x_access_token: Annotated[str | None, Header(alias="X-Access-Token")] = None,
) -> User:
    settings = get_settings()
    expected = settings.app_access_token.strip()
    provided = _extract_token(authorization, x_access_token)

    strict_auth = not (settings.app_env == "development" and expected in DEFAULT_DEV_TOKENS)
    if strict_auth:
        if not provided or not secrets.compare_digest(provided, expected):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing access token.",
            )

    return get_or_create_owner_user(db, expected or "local-dev")
