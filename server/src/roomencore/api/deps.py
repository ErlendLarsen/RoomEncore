"""Shared request dependencies."""

from fastapi import Request

from roomencore.errors import Unavailable
from roomencore.music.accounts import AccountStore
from roomencore.music.catalog import ServiceShelf
from roomencore.music.connect import ProviderFactory
from roomencore.music.playlist_edits import PlaylistEditor
from roomencore.music.ref_registry import Registry
from roomencore.music.registry import Music
from roomencore.party.store import PartyStore
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore


def get_backend(request: Request) -> SonosBackend:
    return request.app.state.backend


def get_music(request: Request) -> Music:
    return request.app.state.music


def get_store(request: Request) -> StateStore:
    return request.app.state.store


def get_registry(request: Request) -> Registry:
    return request.app.state.registry


def get_accounts(request: Request) -> AccountStore:
    return request.app.state.accounts


def get_editor(request: Request) -> PlaylistEditor:
    return request.app.state.playlist_editor


def get_factory(request: Request) -> ProviderFactory:
    return request.app.state.accounts_factory


def get_shelf(request: Request) -> ServiceShelf:
    shelf = request.app.state.shelf
    if shelf is None:
        raise Unavailable("music services need speakers")
    return shelf


def get_party(request: Request) -> PartyStore:
    return request.app.state.party
