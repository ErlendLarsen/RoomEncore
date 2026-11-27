import pytest
from starlette.websockets import WebSocketDisconnect

from roomencore.model import Track

from .conftest import TOKEN

WS = f"/api/v1/ws?token={TOKEN}"


def test_ws_rejects_bad_token(client):
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect("/api/v1/ws?token=wrong") as ws:
            ws.receive_json()
    assert exc.value.code == 4401


def test_ws_bad_token_is_accepted_then_closed_so_browsers_see_4401(client):
    # Closing before accept becomes an HTTP 403 in uvicorn, and browsers only see code 1006.
    with client.websocket_connect("/api/v1/ws?token=wrong") as ws:
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
    assert exc.value.code == 4401


def test_ws_sends_initial_state(client):
    with client.websocket_connect(WS) as ws:
        message = ws.receive_json()
    assert message["type"] == "state"
    assert set(message["state"]["speakers"]) == {"RINCON_A", "RINCON_B", "RINCON_C"}


def test_ws_pushes_state_after_command(client):
    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        client.post("/api/v1/groups/RINCON_A/play")
        message = ws.receive_json()
    assert message["type"] == "state"
    assert message["state"]["groups"]["RINCON_A"]["playback"] == "playing"


def test_external_queue_edit_pushes_queue_changed(client, fake):
    track = Track("t", None, None, None, 1, "u", None)
    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        client.portal.call(fake.external_queue_edit, "RINCON_A", [track])
        messages = [ws.receive_json() for _ in range(2)]
    assert {"type": "queue_changed", "group_id": "RINCON_A", "queue_version": 1} in messages


def test_enqueue_failure_pushed_as_error(client, fake):
    from roomencore.errors import SpeakerError

    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        fake.fail_next(SpeakerError("timeout"))
        client.post("/api/v1/groups/RINCON_A/queue", json={"uri": "x", "mode": "end"})
        message = ws.receive_json()
    assert message == {"type": "error", "group_id": "RINCON_A", "error": "speaker_error",
                       "detail": "timeout"}


def test_ping_pong(client):
    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}


def test_scene_changes_pushed(client):
    scene = {"name": "S", "speakers": [{"speaker_id": "RINCON_A", "volume": 10}],
             "coordinator_speaker_id": "RINCON_A"}
    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        client.post("/api/v1/scenes", json=scene)
        assert ws.receive_json() == {"type": "scenes_changed"}
        client.delete("/api/v1/scenes/s")
        assert ws.receive_json() == {"type": "scenes_changed"}


def test_music_events_forwarded_as_is(client):
    store = client.app.state.store
    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        client.portal.call(store.music_event, {"type": "music_accounts_changed"})
        assert ws.receive_json() == {"type": "music_accounts_changed"}


def test_party_changes_push_party_changed(client):
    with client.websocket_connect(WS) as ws:
        ws.receive_json()
        client.app.state.store.party_changed()
        assert ws.receive_json() == {"type": "party_changed"}
