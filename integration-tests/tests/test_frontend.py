"""The built card is served from www/ and registered as an extra JS module, if present."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

from custom_components.roomencore import frontend
from custom_components.roomencore.const import DOMAIN


async def test_registers_built_card(hass: HomeAssistant, hass_client_no_auth,
                                    tmp_path: Path) -> None:
    (tmp_path / "roomencore-panel.js").write_text("customElements;")
    with (patch.object(frontend, "WWW", tmp_path),
          patch.object(frontend, "add_extra_js_url") as add):
        assert await async_setup_component(hass, DOMAIN, {})
    add.assert_called_once_with(hass, "/roomencore_static/roomencore-panel.js?v=0.12.0-rc.1")
    client = await hass_client_no_auth()
    resp = await client.get("/roomencore_static/roomencore-panel.js")
    assert resp.status == 200
    assert await resp.text() == "customElements;"


async def test_missing_card_warns_and_skips(hass: HomeAssistant, tmp_path: Path,
                                            caplog: pytest.LogCaptureFixture) -> None:
    with (patch.object(frontend, "WWW", tmp_path),
          patch.object(frontend, "add_extra_js_url") as add):
        assert await async_setup_component(hass, DOMAIN, {})
    add.assert_not_called()
    assert caplog.text.count("roomencore-panel.js") == 1
