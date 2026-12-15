"""Authorization-code + PKCE sign-in for the user's own Spotify developer app.

Nothing listens on REDIRECT_URI: the user copies the address the browser lands on and
pastes it back, and parse_redirect takes the code from it.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from urllib.parse import parse_qs, urlencode, urlparse

import aiohttp

from ....errors import InvalidRequest, ServiceError

AUTHORIZE_URL = "https://accounts.spotify.com/authorize"
TOKEN_URL = "https://accounts.spotify.com/api/token"
REDIRECT_URI = "http://127.0.0.1:8585/callback"
RELAY_URI = "https://erlendlarsen.github.io/RoomEncore/spotify-callback/"
SCOPES = (
    "playlist-read-private", "playlist-read-collaborative", "playlist-modify-private",
    "playlist-modify-public", "user-library-read", "user-library-modify",
    "user-read-recently-played",
)


def begin(client_id: str, redirect_uri: str = REDIRECT_URI,
          origin: str | None = None) -> tuple[str, str, str]:
    """(authorize url, code verifier, state) for one sign-in attempt.

    With origin, the state is "<random>.<base64url(origin)>" so the relay page knows where
    to send the browser back; the server never trusts it.
    """
    verifier = secrets.token_urlsafe(64)
    state = secrets.token_urlsafe(16)
    if origin:
        state += "." + base64.urlsafe_b64encode(origin.encode()).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    params = {
        "client_id": client_id, "response_type": "code", "redirect_uri": redirect_uri,
        "code_challenge_method": "S256", "code_challenge": challenge.rstrip(b"=").decode(),
        "scope": " ".join(SCOPES), "state": state,
    }
    return f"{AUTHORIZE_URL}?{urlencode(params)}", verifier, state


def parse_redirect(url: str, state: str) -> str:
    """The authorization code from the pasted redirect address."""
    q = {k: v[0] for k, v in parse_qs(urlparse(url.strip()).query).items()}
    if q.get("error"):
        raise InvalidRequest("Spotify sign-in was not approved")
    if not hmac.compare_digest(q.get("state", "").encode(), state.encode()):
        raise InvalidRequest("That address is not from this sign-in; start again")
    if not q.get("code"):
        raise InvalidRequest("That address has no sign-in code")
    return q["code"]


async def exchange(session: aiohttp.ClientSession, client_id: str, code: str, verifier: str,
                   token_url: str = TOKEN_URL, redirect_uri: str = REDIRECT_URI) -> dict:
    """Swap the code for tokens: {"access_token", "refresh_token", ...}."""
    form = {"grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri,
            "client_id": client_id, "code_verifier": verifier}
    try:
        async with session.post(token_url, data=form,
                                timeout=aiohttp.ClientTimeout(total=10)) as resp:
            data = await resp.json(content_type=None) or {}
            status = resp.status
    except (TimeoutError, aiohttp.ClientError, ValueError) as e:
        raise ServiceError(f"Spotify unreachable: {type(e).__name__}") from None
    if status >= 400 or "refresh_token" not in data:
        raise InvalidRequest("Spotify didn't accept that sign-in; check the client ID")
    return data

