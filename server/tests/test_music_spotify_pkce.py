"""PKCE helpers take the redirect address (relay or paste)."""
import base64
from urllib.parse import parse_qs, urlparse

import aiohttp
from aiohttp import web
from aiohttp.test_utils import TestServer

from roomencore.music.providers.spotify_web import pkce


def _q(url):
    return {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}


def test_relay_uri_constant():
    assert pkce.RELAY_URI == "https://erlendlarsen.github.io/RoomEncore/spotify-callback/"


def test_begin_uses_given_redirect_uri():
    url, _, _ = pkce.begin("cid", pkce.RELAY_URI)
    assert _q(url)["redirect_uri"] == pkce.RELAY_URI


def test_begin_state_carries_origin():
    url, _, state = pkce.begin("cid", pkce.RELAY_URI, origin="http://ha.local:8585")
    assert _q(url)["state"] == state
    rand, enc = state.split(".")
    assert rand
    assert base64.urlsafe_b64decode(enc + "=" * (-len(enc) % 4)).decode() == "http://ha.local:8585"


def test_begin_state_without_origin_has_no_dot():
    _, _, state = pkce.begin("cid")
    assert "." not in state


async def test_exchange_posts_given_redirect_uri():
    posts = []

    async def token(req):
        posts.append(dict(await req.post()))
        return web.json_response({"access_token": "a", "refresh_token": "r"})

    app = web.Application()
    app.router.add_post("/api/token", token)
    async with TestServer(app) as srv, aiohttp.ClientSession() as s:
        await pkce.exchange(s, "cid", "abc", "ver", token_url=str(srv.make_url("/api/token")),
                            redirect_uri=pkce.RELAY_URI)
    assert posts[-1]["redirect_uri"] == pkce.RELAY_URI
