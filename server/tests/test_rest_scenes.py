SCENE = {
    "name": "Dinner",
    "speakers": [{"speaker_id": "RINCON_A", "volume": 20},
                 {"speaker_id": "RINCON_B", "volume": 30}],
    "coordinator_speaker_id": "RINCON_A",
    "source": {"id": "p1", "title": "Mix", "subtitle": None, "art_url": None,
               "kind": "playlist", "service": "Sonos", "uri": "uri:mix", "metadata": None,
               "queueable": True},
    "shuffle": True,
    "repeat": "all",
}
URL = "/api/v1/scenes"


def test_crud_round_trip(client):
    assert client.get(URL).json() == []
    created = client.post(URL, json=SCENE)
    assert created.status_code == 201
    scene = created.json()
    assert scene["id"] == "dinner"
    assert scene["speakers"][1] == {"speaker_id": "RINCON_B", "volume": 30, "bass": None,
                                 "treble": None, "loudness": None}
    assert client.get(URL).json() == [scene]
    updated = client.put(f"{URL}/dinner", json={**SCENE, "name": "Supper", "source": None})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Supper" and updated.json()["source"] is None
    assert client.delete(f"{URL}/dinner").status_code == 204
    assert client.get(URL).json() == []


def test_unknown_id_is_404(client):
    assert client.put(f"{URL}/nope", json=SCENE).status_code == 404
    assert client.delete(f"{URL}/nope").status_code == 404
    assert client.post(f"{URL}/nope/play").status_code == 404


def test_invalid_draft_is_400(client):
    response = client.post(URL, json={**SCENE, "speakers": []})
    assert response.status_code == 400
    assert response.json()["error"] == "invalid_request"
    assert client.post(URL, json={**SCENE, "coordinator_speaker_id": "X"}).status_code == 400


def test_malformed_body_is_422(client):
    assert client.post(URL, json={"name": "x"}).status_code == 422


def test_requires_token(client):
    assert client.get(URL, headers={"Authorization": "Bearer nope"}).status_code == 401


def test_play_groups_speakers(client):
    client.post(URL, json=SCENE)
    response = client.post(f"{URL}/dinner/play")
    assert response.status_code == 202
    group = client.get("/api/v1/state").json()["groups"]["RINCON_A"]
    assert set(group["member_ids"]) == {"RINCON_A", "RINCON_B"}


def test_play_failure_pushed_as_error(client, fake):
    from roomencore.errors import SpeakerError

    client.post(URL, json=SCENE)
    with client.websocket_connect("/api/v1/ws?token=test-token") as ws:
        ws.receive_json()
        fake.fail_next(SpeakerError("timeout"))
        client.post(f"{URL}/dinner/play")
        message = ws.receive_json()
    assert message["type"] == "error" and message["group_id"] == "RINCON_A"


EXTRAS = {
    "speakers": [{"speaker_id": "RINCON_A", "volume": 20, "bass": 4, "treble": -3,
                  "loudness": False},
                 {"speaker_id": "RINCON_B", "volume": 30}],
    "crossfade": True,
    "sleep_timer_min": 30,
}


def test_extras_round_trip(client):
    created = client.post(URL, json={**SCENE, **EXTRAS})
    assert created.status_code == 201
    scene = created.json()
    assert scene["crossfade"] is True and scene["sleep_timer_min"] == 30
    assert scene["speakers"][0] == EXTRAS["speakers"][0]
    assert scene["speakers"][1]["bass"] is None
    assert client.get(URL).json() == [scene]


def test_scene_without_extras_has_null_extras(client):
    scene = client.post(URL, json=SCENE).json()
    assert scene["crossfade"] is None and scene["sleep_timer_min"] is None


def test_out_of_range_extras_are_400(client):
    for minutes in (0, 1440):
        assert client.post(URL, json={**SCENE, "sleep_timer_min": minutes}).status_code == 400
    bad = [{"speaker_id": "RINCON_A", "volume": 20, "bass": 11}]
    assert client.post(URL, json={**SCENE, "speakers": bad}).status_code == 400
