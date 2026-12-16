"""Spotify Web API: PKCE sign-in and the token-refreshing client (spec §7.8)."""
import base64
import hashlib
from urllib.parse import parse_qs, urlparse

import aiohttp
import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from roomencore.errors import InvalidRequest, ProviderAuthExpired, ServiceError, error_code
from roomencore.music.accounts import AccountStore
from roomencore.music.providers.spotify_web import pkce
from roomencore.music.providers.spotify_web.client import ACCOUNT, SpotifyClient


class Api:
    def __init__(self):
        self.access = "fresh-access"
        self.calls = []
        self.token_posts = []
        self.rotate = None
        self.grant_error = None
        self.always_429 = False
        self.refuse = False

    async def token(self, req):
        form = dict(await req.post())
        self.token_posts.append(form)
        if self.grant_error:
            return web.json_response({"error": self.grant_error}, status=400)
        out = {"access_token": self.access, "expires_in": 3600}
        if form.get("grant_type") == "authorization_code":
            out["refresh_token"] = "first-refresh"
        if self.rotate:
            out["refresh_token"] = self.rotate
        return web.json_response(out)

    async def api(self, req):
        self.calls.append((req.method, req.path))
        if self.always_429:
            return web.Response(status=429, headers={"Retry-After": "30"})
        if req.headers.get("Authorization") != f"Bearer {self.access}":
            return web.Response(status=401)
        if self.refuse:
            return web.json_response({"error": {"status": 400, "message": "Invalid limit"}},
                                     status=400)
        return web.json_response({"id": "me"})


@pytest.fixture
async def api():
    a = Api()
    app = web.Application()
    app.router.add_post("/api/token", a.token)
    app.router.add_route("*", "/v1/{tail:.*}", a.api)
    server = TestServer(app)
    await server.start_server()
    a.url = str(server.make_url("")).rstrip("/")
    yield a
    await server.close()


@pytest.fixture
def accounts(tmp_path):
    acc = AccountStore(tmp_path / "accounts.json")
    acc.set(ACCOUNT, {"client_id": "cid", "refresh_token": "old-refresh",
                      "access_token": "stale-access"})
    return acc


def _client(api, accounts, sleeps=None):
    async def sleep(s):
        sleeps.append(s)
    return SpotifyClient(accounts, "cid", base_url=api.url, token_url=api.url + "/api/token",
                         sleep=sleep if sleeps is not None else None)


def test_begin_url_has_s256_challenge_scopes_and_redirect():
    url, verifier, state = pkce.begin("cid")
    q = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
    assert url.startswith("https://accounts.spotify.com/authorize?")
    assert q["client_id"] == "cid" and q["response_type"] == "code"
    assert q["redirect_uri"] == pkce.REDIRECT_URI == "http://127.0.0.1:8585/callback"
    assert q["code_challenge_method"] == "S256" and q["state"] == state
    want = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=")
    assert q["code_challenge"] == want.decode()
    assert set(q["scope"].split()) == set(pkce.SCOPES)
    assert "user-read-recently-played" in pkce.SCOPES and len(pkce.SCOPES) == 7
    assert 43 <= len(verifier) <= 128


def test_parse_redirect_returns_code():
    assert pkce.parse_redirect(f"{pkce.REDIRECT_URI}?code=abc&state=s1", "s1") == "abc"


@pytest.mark.parametrize("url", [
    "http://127.0.0.1:8585/callback?code=abc&state=other",
    "http://127.0.0.1:8585/callback?error=access_denied&state=s1",
    "http://127.0.0.1:8585/callback?state=s1",
    "not a url",
])
def test_bad_redirect_is_invalid_request(url):
    with pytest.raises(InvalidRequest) as e:
        pkce.parse_redirect(url, "s1")
    assert error_code(e.value)[0] == 400


async def test_exchange_posts_code_and_verifier(api):
    async with aiohttp.ClientSession() as s:
        out = await pkce.exchange(s, "cid", "abc", "ver", token_url=api.url + "/api/token")
    assert out["refresh_token"] == "first-refresh"
    assert api.token_posts[-1] == {"grant_type": "authorization_code", "code": "abc",
                                   "redirect_uri": pkce.REDIRECT_URI, "client_id": "cid",
                                   "code_verifier": "ver"}


async def test_401_refreshes_once_and_retries(api, accounts):
    assert await _client(api, accounts).get("/v1/me") == {"id": "me"}
    assert api.calls == [("GET", "/v1/me"), ("GET", "/v1/me")]
    assert api.token_posts == [{"grant_type": "refresh_token", "refresh_token": "old-refresh",
                                "client_id": "cid"}]
    assert accounts.get(ACCOUNT)["access_token"] == "fresh-access"


async def test_rotated_refresh_token_is_saved(api, accounts):
    api.rotate = "new-refresh"
    await _client(api, accounts).get("/v1/me")
    assert accounts.get(ACCOUNT)["refresh_token"] == "new-refresh"


async def test_unrotated_refresh_token_is_kept(api, accounts):
    await _client(api, accounts).get("/v1/me")
    assert accounts.get(ACCOUNT)["refresh_token"] == "old-refresh"


async def test_invalid_grant_is_auth_expired(api, accounts):
    api.grant_error = "invalid_grant"
    with pytest.raises(ProviderAuthExpired) as e:
        await _client(api, accounts).get("/v1/me")
    assert "old-refresh" not in str(e.value) and "stale-access" not in str(e.value)


async def test_429_twice_is_service_error_after_capped_sleep(api, accounts):
    api.always_429 = True
    sleeps = []
    with pytest.raises(ServiceError):
        await _client(api, accounts, sleeps).get("/v1/me")
    assert sleeps == [5] and len(api.calls) == 2


async def test_a_refusal_is_logged_with_spotifys_own_words(api, accounts, caplog):
    api.refuse = True
    with pytest.raises(ServiceError):
        await _client(api, accounts).get("/v1/search", params={"q": "secret words"})
    assert "Spotify answered 400 to GET /v1/search" in caplog.text
    assert "Invalid limit" in caplog.text
    assert "secret words" not in caplog.text and "access" not in caplog.text
