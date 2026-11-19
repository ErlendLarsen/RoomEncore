"""Config flow: add a server by URL + token, or confirm one the add-on announced."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.service_info.hassio import HassioServiceInfo
from yarl import URL

from .client import CannotConnect, InvalidAuth, RoomEncoreClient
from .const import CONF_TOKEN, CONF_URL, CONF_VERIFY_SSL, DOMAIN

USER_SCHEMA = vol.Schema({vol.Required(CONF_URL): str, vol.Required(CONF_TOKEN): str})


def parse_url(raw: str) -> URL | None:
    try:
        url = URL(raw.strip())
    except ValueError:
        return None
    if url.scheme not in ("http", "https") or not url.host:
        return None
    return url


def host_port(url: URL) -> str:
    return f"{url.host}:{url.port}"


class RoomEncoreConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    def __init__(self) -> None:
        self._discovered: dict[str, Any] = {}

    async def _check(self, url: str, token: str, verify_ssl: bool = True) -> str | None:
        """None when the server accepts the token, else an error key."""
        session = async_get_clientsession(self.hass, verify_ssl=verify_ssl)
        client = RoomEncoreClient(session, url, token)
        try:
            await client.get_state()
        except InvalidAuth:
            return "invalid_auth"
        except CannotConnect:
            return "cannot_connect"
        return None

    def _create(self, url: URL, token: str,
                extra: dict[str, Any] | None = None) -> ConfigFlowResult:
        return self.async_create_entry(
            title=f"RoomEncore ({host_port(url)})",
            data={CONF_URL: str(url).rstrip("/"), CONF_TOKEN: token, **(extra or {})})

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url = parse_url(user_input[CONF_URL])
            if url is None:
                errors["base"] = "invalid_url"
            else:
                url = url.with_path("").with_query(None).with_fragment(None)
                await self.async_set_unique_id(host_port(url))
                self._abort_if_unique_id_configured()
                token = user_input[CONF_TOKEN].strip()
                if (error := await self._check(str(url), token)) is None:
                    return self._create(url, token)
                errors["base"] = error
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(
                USER_SCHEMA, {CONF_URL: (user_input or {}).get(CONF_URL, "")}),
            errors=errors)

    async def async_step_hassio(self, discovery_info: HassioServiceInfo) -> ConfigFlowResult:
        config = discovery_info.config
        # The add-on serves only TLS when it has a certificate. That certificate names its
        # public host, not the loopback/advertised address HA uses, so don't verify it.
        ssl = bool(config.get("ssl", False))
        url = URL.build(scheme="https" if ssl else "http", host=str(config["host"]),
                        port=int(config["port"]))
        found: dict[str, Any] = {CONF_URL: str(url), CONF_TOKEN: str(config["token"])}
        if ssl:
            found[CONF_VERIFY_SSL] = False
        if entry := await self.async_set_unique_id(host_port(url)):
            # A known server with a new token or scheme: store it and reload, whatever state
            # the entry is in (a refused token leaves it in SETUP_ERROR, which
            # _abort_if_unique_id_configured would not reload). Unchanged: no reload.
            rest = {k: v for k, v in entry.data.items() if k != CONF_VERIFY_SSL}
            return self.async_update_reload_and_abort(
                entry, data={**rest, **found},
                reason="already_configured", reload_even_if_entry_is_unchanged=False)
        self._discovered = found
        return await self.async_step_hassio_confirm()

    async def async_step_hassio_confirm(
            self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        url = URL(self._discovered[CONF_URL])
        errors: dict[str, str] = {}
        if user_input is not None:
            token = self._discovered[CONF_TOKEN]
            verify = self._discovered.get(CONF_VERIFY_SSL, True)
            if (error := await self._check(str(url), token, verify)) is None:
                return self._create(url, token, {} if verify else {CONF_VERIFY_SSL: False})
            errors["base"] = error
        return self.async_show_form(
            step_id="hassio_confirm", errors=errors,
            description_placeholders={"host": host_port(url)})
