import time
from datetime import UTC, datetime

from fastapi.testclient import TestClient

from roomencore.history.store import Play

DAY = 86400


def _play(ref, at, speakers=("RINCON_A",), provider="apple", title="T"):
    return Play(at=at, ref=ref, kind="track", title=title, provider=provider,
                group_id="RINCON_A", speakers=tuple(speakers), origin="roomencore",
                subtitle="Artist", art_url="http://art")


def _seed_habit(client, ref="apple:track:h", speakers=("RINCON_A",)):
    """Two plays on different days at the current time of day, so it scores."""
    now = time.time()
    for d in (1, 2):
        client.app.state.history.add(_play(ref, now - d * DAY, speakers))


def test_recent_shape(client):
    client.app.state.history.add(_play("apple:track:a", 1_700_000_000, ("RINCON_A", "RINCON_B")))
    body = client.get("/api/v1/history/recent").json()
    (item,) = body["items"]
    assert item["ref"] == "apple:track:a" and item["title"] == "T"
    assert item["speakers"] == ["RINCON_A", "RINCON_B"]
    played = datetime.fromisoformat(item["played_at"].replace("Z", "+00:00"))
    assert played == datetime.fromtimestamp(1_700_000_000, UTC)


def test_recent_limit_bounds(client):
    for n in (0, 51):
        assert client.get(f"/api/v1/history/recent?limit={n}").status_code == 422
        assert client.get(f"/api/v1/suggestions?limit={n}").status_code == 422


def test_recent_speaker_filter(client):
    h = client.app.state.history
    h.add(_play("apple:track:a", 100, ("RINCON_A",)))
    h.add(_play("apple:track:b", 200, ("RINCON_B",)))
    items = client.get("/api/v1/history/recent?speaker_id=RINCON_B").json()["items"]
    assert [i["ref"] for i in items] == ["apple:track:b"]


def test_suggestions_shape_and_score(client):
    _seed_habit(client)
    (item,) = client.get("/api/v1/suggestions").json()["items"]
    assert item["ref"] == "apple:track:h"
    assert isinstance(item["score"], float) and item["score"] == round(item["score"], 3)
    assert 0 < item["score"] <= 2


def test_suggestions_exclude_now_playing(client):
    _seed_habit(client)
    _seed_habit(client, "apple:track:other")
    client.app.state.registry.ref_for_uri = lambda uri: "apple:track:h"
    group = next(iter(client.app.state.store.snapshot().groups.values()))
    track = type("T", (), {"uri": "x:1"})()
    playing = type("G", (), {"id": group.id, "member_ids": group.member_ids,
                             "playback": "playing", "track": track})()
    client.app.state.store.snapshot = lambda: type("S", (), {"groups": {group.id: playing}})()
    refs = [i["ref"] for i in client.get("/api/v1/suggestions").json()["items"]]
    assert refs == ["apple:track:other"]


def test_delete_history_204_and_empty(client):
    client.app.state.history.add(_play("apple:track:a", 100))
    assert client.delete("/api/v1/history").status_code == 204
    assert client.get("/api/v1/history/recent").json() == {"items": []}


def test_requires_token(client):
    bare = TestClient(client.app)
    assert bare.get("/api/v1/history/recent").status_code == 401
    assert bare.get("/api/v1/suggestions").status_code == 401
    assert bare.delete("/api/v1/history").status_code == 401


def test_rows_for_removed_provider_still_listed(client):
    client.app.state.history.add(_play("gone:track:x", 100, provider="gone"))
    (item,) = client.get("/api/v1/history/recent").json()["items"]
    assert item["ref"] == "gone:track:x" and item["provider"] == "gone"
