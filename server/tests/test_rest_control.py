from roomencore.errors import SpeakerError


def state(client):
    return client.get("/api/v1/state").json()


def test_get_state_lists_three_rooms_and_groups(client):
    data = state(client)
    assert set(data["rooms"]) == {"RINCON_A", "RINCON_B", "RINCON_C"}
    assert len(data["groups"]) == 3


def test_play_sets_group_playing(client):
    assert client.post("/api/v1/groups/RINCON_A/play").status_code == 204
    assert state(client)["groups"]["RINCON_A"]["playback"] == "playing"


def test_group_volume_validation(client):
    url = "/api/v1/groups/RINCON_A/volume"
    assert client.post(url, json={"volume": 101}).status_code == 422
    assert client.post(url, json={"volume": -1}).status_code == 422
    assert client.post(url, json={"volume": 40}).status_code == 204
    assert state(client)["rooms"]["RINCON_A"]["volume"] == 40


def test_regroup_then_old_group_id_404(client):
    response = client.put("/api/v1/groups",
                          json={"coordinator_id": "RINCON_A", "member_ids": ["RINCON_B"]})
    assert response.status_code == 200
    assert response.json() == {"group_id": "RINCON_A"}
    stale = client.post("/api/v1/groups/RINCON_B/play")
    assert stale.status_code == 404
    assert stale.json()["error"] == "not_found"


def test_speaker_error_maps_to_502_and_server_survives(client, fake):
    fake.fail_next(SpeakerError("timeout"))
    failed = client.post("/api/v1/groups/RINCON_A/pause")
    assert failed.status_code == 502
    assert failed.json() == {"error": "speaker_error", "detail": "timeout"}
    assert client.post("/api/v1/groups/RINCON_A/pause").status_code == 204


def test_unavailable_room_shown_in_state(client, fake):
    fake.set_unavailable("RINCON_C")
    assert state(client)["rooms"]["RINCON_C"]["available"] is False


def test_room_mute_and_play_mode(client):
    assert client.post("/api/v1/rooms/RINCON_B/mute", json={"muted": True}).status_code == 204
    assert client.post("/api/v1/groups/RINCON_A/play-mode",
                       json={"shuffle": True, "repeat": "all"}).status_code == 204
    data = state(client)
    assert data["rooms"]["RINCON_B"]["muted"] is True
    assert data["groups"]["RINCON_A"]["shuffle"] is True
    assert data["groups"]["RINCON_A"]["repeat"] == "all"
