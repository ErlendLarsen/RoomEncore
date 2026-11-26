import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings

from .conftest import AUTH, TOKEN

PAIR = "/api/v1/pairing"
CLAIM = "/api/v1/pairing/claim"


@pytest.fixture
def app(tmp_path, fake, music):
    return create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=fake, music=music)


@pytest.fixture
def anon(app):
    with TestClient(app) as c:
        yield c


def test_create_needs_token(anon):
    assert anon.post(PAIR).status_code == 401


def test_create_returns_code_and_pair_url(anon):
    r = anon.post(PAIR, headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"code", "expires_at", "pair_url"}
    assert len(body["code"]) == 6 and body["code"].isdigit()
    assert body["pair_url"] == f"http://testserver/#pair={body['code']}"
    assert isinstance(body["expires_at"], float)


def test_pair_url_uses_public_url(app, anon):
    app.state.settings_store.public_url = lambda: "https://music.example.com"
    body = anon.post(PAIR, headers=AUTH).json()
    assert body["pair_url"] == f"https://music.example.com/#pair={body['code']}"


def test_claim_returns_api_token_once(anon):
    code = anon.post(PAIR, headers=AUTH).json()["code"]
    r = anon.post(CLAIM, json={"code": code})
    assert r.status_code == 200 and r.json() == {"token": TOKEN}
    r = anon.post(CLAIM, json={"code": code})
    assert r.status_code == 404 and r.json()["error"] == "not_found"


def test_claim_wrong_code_is_404(anon):
    r = anon.post(CLAIM, json={"code": "12345x"})
    assert r.status_code == 404 and r.json()["error"] == "not_found"


def test_claim_rate_limited_after_five_failures(anon):
    code = anon.post(PAIR, headers=AUTH).json()["code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        assert anon.post(CLAIM, json={"code": wrong}).status_code == 404
    r = anon.post(CLAIM, json={"code": code})
    assert r.status_code == 429 and r.json()["error"] == "rate_limited"


def test_successful_claims_do_not_count_toward_limit(anon):
    for _ in range(7):
        code = anon.post(PAIR, headers=AUTH).json()["code"]
        assert anon.post(CLAIM, json={"code": code}).status_code == 200


def test_claim_rejects_long_code(anon):
    assert anon.post(CLAIM, json={"code": "1" * 300}).status_code == 422


def test_guest_token_cannot_make_a_code(app, anon):
    party = app.state.party.start("RINCON_A", "spotify", approval=True, max_waiting=3,
                                  max_total=None)
    joined = anon.post("/api/v1/party/join", json={"code": party.code, "name": "Ann"})
    guest = joined.json()["token"]
    r = anon.post(PAIR, headers={"Authorization": f"Bearer {guest}"})
    assert r.status_code == 401


def test_cancelled_code_fails_from_a_fresh_client(app, anon):
    code = anon.post(PAIR, headers=AUTH).json()["code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(20):
        app.state.pairing.claim(wrong)
    r = anon.post(CLAIM, json={"code": code})
    assert r.status_code == 404
