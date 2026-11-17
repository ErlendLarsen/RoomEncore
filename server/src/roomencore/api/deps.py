"""Shared request dependencies."""

from fastapi import Request

from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


def get_backend(request: Request) -> SonosBackend:
    return request.app.state.backend


def get_store(request: Request) -> StateStore:
    return request.app.state.store
