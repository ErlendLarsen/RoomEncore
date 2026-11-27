from roomencore.errors import SpeakerError


def state(client):
    return client.get("/api/v1/state").json()


def test_get_state_lists_three_speakers_and_groups(client):
    data = state(client)
    assert set(data["speakers"]) == {"RINCON_A", "RINCON_B", "RINCON_C"}
    assert len(data["groups"]) == 3


def test_play_sets_group_playing(client):
    assert client.post("/api/v1/groups/RINCON_A/play").status_code == 204
    assert state(client)["groups"]["RINCON_A"]["playback"] == "playing"


def test_group_volume_validation(client):
    url = "/api/v1/groups/RINCON_A/volume"
    assert client.post(url, json={"volume": 101}).status_code == 422
    assert client.post(url, json={"volume": -1}).status_code == 422
    assert client.post(url, json={"volume": 40}).status_code == 204
    assert state(client)["speakers"]["RINCON_A"]["volume"] == 40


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


def test_unavailable_speaker_shown_in_state(client, fake):
    fake.set_unavailable("RINCON_C")
    assert state(client)["speakers"]["RINCON_C"]["available"] is False


def test_speaker_mute_and_play_mode(client):
    assert client.post("/api/v1/speakers/RINCON_B/mute", json={"muted": True}).status_code == 204
    assert client.post("/api/v1/groups/RINCON_A/play-mode",
                       json={"shuffle": True, "repeat": "all"}).status_code == 204
    data = state(client)
    assert data["speakers"]["RINCON_B"]["muted"] is True
    assert data["groups"]["RINCON_A"]["shuffle"] is True
    assert data["groups"]["RINCON_A"]["repeat"] == "all"


def test_crossfade_route(client):
    assert client.post("/api/v1/groups/RINCON_A/crossfade", json={"on": True}).status_code == 204
    assert state(client)["groups"]["RINCON_A"]["crossfade"] is True
    assert client.post("/api/v1/groups/RINCON_A/crossfade", json={"on": False}).status_code == 204
    assert state(client)["groups"]["RINCON_A"]["crossfade"] is False


def test_sleep_timer_route(client):
    url = "/api/v1/groups/RINCON_A/sleep-timer"
    assert client.post(url, json={"minutes": 30}).status_code == 204
    assert state(client)["groups"]["RINCON_A"]["sleep_timer_s"] == 1800
    assert client.post(url, json={"minutes": 0}).status_code == 204
    assert state(client)["groups"]["RINCON_A"]["sleep_timer_s"] is None
    client.post(url, json={"minutes": 5})
    assert client.post(url, json={"minutes": None}).status_code == 204
    assert state(client)["groups"]["RINCON_A"]["sleep_timer_s"] is None


def test_sleep_timer_validation(client):
    url = "/api/v1/groups/RINCON_A/sleep-timer"
    assert client.post(url, json={"minutes": 1440}).status_code == 422
    assert client.post(url, json={"minutes": -1}).status_code == 422
    assert client.post(url, json={"minutes": 1439}).status_code == 204


def test_sleep_timer_requires_minutes(client):
    url = "/api/v1/groups/RINCON_A/sleep-timer"
    client.post(url, json={"minutes": 5})
    assert client.post(url, json={}).status_code == 422
    assert client.post(url, json={"minute": 30}).status_code == 422
    assert state(client)["groups"]["RINCON_A"]["sleep_timer_s"] == 300
    assert client.post(url, json={"minutes": None}).status_code == 204
    assert state(client)["groups"]["RINCON_A"]["sleep_timer_s"] is None


def test_eq_route(client):
    url = "/api/v1/speakers/RINCON_B/eq"
    assert client.post(url, json={"bass": 4, "treble": -3, "loudness": False}).status_code == 204
    speaker = state(client)["speakers"]["RINCON_B"]
    assert (speaker["bass"], speaker["treble"], speaker["loudness"]) == (4, -3, False)
    assert client.post(url, json={"bass": 2}).status_code == 204
    speaker = state(client)["speakers"]["RINCON_B"]
    assert (speaker["bass"], speaker["treble"], speaker["loudness"]) == (2, -3, False)


def test_eq_validation(client, fake):
    url = "/api/v1/speakers/RINCON_B/eq"
    assert client.post(url, json={"bass": 11}).status_code == 422
    assert client.post(url, json={"treble": -11}).status_code == 422
    assert client.post(url, json={}).status_code == 400
    assert client.post(url, json={"bass": None}).status_code == 400
    fake.set_eq_supported("RINCON_B", False)
    assert client.post(url, json={"bass": 1}).status_code == 400


def test_extras_unknown_ids_404(client):
    assert client.post("/api/v1/groups/NOPE/crossfade", json={"on": True}).status_code == 404
    assert client.post("/api/v1/groups/NOPE/sleep-timer", json={"minutes": 5}).status_code == 404
    assert client.post("/api/v1/speakers/NOPE/eq", json={"bass": 1}).status_code == 404


def test_eq_sub_and_surround(client, fake):
    url = "/api/v1/speakers/RINCON_B/eq"
    speaker = state(client)["speakers"]["RINCON_B"]
    assert (speaker["sub_gain"], speaker["surround_tv"],
            speaker["surround_music"]) == (None, None, None)
    assert client.post(url, json={"sub_gain": 1}).status_code == 400
    fake.set_home_theatre("RINCON_B", sub=True, surrounds=True)
    body = {"sub_gain": -5, "surround_tv": 3, "surround_music": 15}
    assert client.post(url, json=body).status_code == 204
    speaker = state(client)["speakers"]["RINCON_B"]
    assert (speaker["sub_gain"], speaker["surround_tv"], speaker["surround_music"]) == (-5, 3, 15)
    assert client.post(url, json={"sub_gain": 16}).status_code == 422
    assert client.post(url, json={"surround_music": -16}).status_code == 422


def test_extras_require_token(tmp_path):
    from fastapi.testclient import TestClient

    from roomencore.app import create_app
    from roomencore.config import Settings
    c = TestClient(create_app(Settings(data_dir=tmp_path, token="secret")))
    assert c.post("/api/v1/groups/RINCON_A/crossfade", json={"on": True}).status_code == 401
    assert c.post("/api/v1/groups/RINCON_A/sleep-timer", json={"minutes": 5}).status_code == 401
    assert c.post("/api/v1/speakers/RINCON_A/eq", json={"bass": 1}).status_code == 401


def test_state_carries_audio_format(client, fake):
    from roomencore.audio_format import for_tv
    assert state(client)["groups"]["RINCON_A"]["audio_format"] is None
    fake.set_audio_format("RINCON_A", for_tv("Dolby Atmos (DD+)"))
    assert state(client)["groups"]["RINCON_A"]["audio_format"] == {
        "badges": ["Dolby Atmos"], "source": "tv", "codec": None, "bit_depth": None,
        "sample_rate": None, "input_format": "Dolby Atmos (DD+)"}
