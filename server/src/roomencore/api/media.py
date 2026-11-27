"""One call returning favourites, playlists, recent plays and suggestions."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request

from roomencore.media.sections import build_sections, parse_sections

router = APIRouter()


@router.get("/media")
async def media(request: Request, sections: str | None = None,
                limit: Annotated[int, Query(ge=1, le=50)] = 12,
                speaker_id: str | None = None) -> dict:
    try:
        names = parse_sections(sections)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"sections": await build_sections(request.app.state, names, limit, speaker_id)}
