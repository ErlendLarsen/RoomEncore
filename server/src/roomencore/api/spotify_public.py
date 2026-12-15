"""The one Spotify route without a bearer token: finishing a relay sign-in.

The pending attempt's random state authorises it, so a call with the wrong state is
refused and leaves the real attempt alone.
"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from roomencore.api.deps import get_factory
from roomencore.api.music_v2 import _body
from roomencore.music.connect import ProviderFactory

router = APIRouter()
Fac = Annotated[ProviderFactory, Depends(get_factory)]


@router.post("/music/spotify/finish")
async def finish(request: Request, factory: Fac) -> dict:
    return await factory.finish("spotify", await _body(request))
