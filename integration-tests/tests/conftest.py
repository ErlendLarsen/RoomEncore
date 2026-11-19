"""Shared fixtures. The integration lives in ../custom_components; put the repo root on
sys.path so Home Assistant's loader (and our imports) find `custom_components.roomencore`."""

from __future__ import annotations

import asyncio
import sys
from collections.abc import AsyncIterator, Callable, Iterator
from pathlib import Path
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tests.fake_server import FakeServer  # noqa: E402


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: None) -> None:
    """Let HA load custom_components in every test."""


@pytest.fixture(autouse=True)
def frontend_loaded(hass) -> None:
    """The manifest depends on frontend, whose package isn't installed here. Mark it as
    already set up so entry setup doesn't try to load it."""
    hass.config.components.add("frontend")


@pytest.fixture(autouse=True)
def no_extra_js() -> Iterator[None]:
    """frontend isn't really set up, so registering the card's JS URL would fail."""
    with patch("custom_components.roomencore.frontend.add_extra_js_url"):
        yield


@pytest.fixture
async def fake_server(socket_enabled: None) -> AsyncIterator[FakeServer]:
    server = FakeServer()
    await server.start()
    yield server
    await server.close()


async def wait_for(predicate: Callable[[], bool], timeout: float = 5.0) -> None:
    """Poll until `predicate()` is true; fail the test after `timeout` seconds."""
    async with asyncio.timeout(timeout):
        while not predicate():
            await asyncio.sleep(0.01)
