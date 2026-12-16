from roomencore.model import MediaItem, Track

L = "/api/v1/library"
Q = "/api/v1/groups/RINCON_A/queue"


def item(i, kind="track"):
    return MediaItem(id=f"t{i}", title=f"T{i}", subtitle=None, art_url=None, kind=kind,
                     service="Sonos", uri=f"uri:{i}", metadata=None)


def test_favorites(client, fake):
    fake.favorites = [item(1, "favorite"),
                      MediaItem("r1", "Radio", None, None, "station", "TuneIn",
                                "x-sonosapi-stream:s1", None, queueable=False)]
    items = client.get(f"{L}/favorites").json()["items"]
    assert [i["kind"] for i in items] == ["favorite", "station"]
    assert items[1]["queueable"] is False


def test_playlists_list_and_create(client):
    assert client.get(f"{L}/playlists").json() == {"items": []}
    response = client.post(f"{L}/playlists", json={"title": "Road trip"})
    assert response.status_code == 201
    pid = response.json()["id"]
    assert pid.startswith("SQ:")
    items = client.get(f"{L}/playlists").json()["items"]
    assert items[0]["id"] == pid and items[0]["title"] == "Road trip"
    assert items[0]["kind"] == "playlist" and items[0]["service"] == "Sonos"


def test_create_playlist_blank_title_422(client):
    assert client.post(f"{L}/playlists", json={"title": "   "}).status_code == 422
    assert client.post(f"{L}/playlists", json={"title": ""}).status_code == 422


def test_playlist_items_paging_and_both_id_forms(client, fake):
    fake.playlists["SQ:3"] = ("Big", [item(i) for i in range(250)])
    for pid in ("SQ:3", "SQ%3A3"):
        data = client.get(f"{L}/playlists/{pid}/items",
                          params={"offset": 100, "limit": 100}).json()
        assert len(data["items"]) == 100 and data["total"] == 250
        assert data["items"][0]["id"] == "t100"


def test_playlist_items_limit_cap_and_unknown_404(client):
    assert client.get(f"{L}/playlists/SQ:9/items", params={"limit": 501}).status_code == 422
    assert client.get(f"{L}/playlists/SQ:9/items").status_code == 404


def test_add_by_uri(client, fake):
    fake.playlists["SQ:1"] = ("P", [])
    r = client.post(f"{L}/playlists/SQ%3A1/items", json={"uri": "uri:x", "metadata": "<m/>"})
    assert r.status_code == 204
    items = client.get(f"{L}/playlists/SQ:1/items").json()["items"]
    assert [i["uri"] for i in items] == ["uri:x"]


def test_add_station_uri_is_refused(client, fake):
    fake.playlists["SQ:1"] = ("P", [])
    r = client.post(f"{L}/playlists/SQ%3A1/items", json={"uri": "x-sonosapi-stream:s1"})
    assert r.status_code == 400 and r.json()["error"] == "not_supported"
    assert client.get(f"{L}/playlists/SQ:1/items").json()["items"] == []


def test_add_episode_uri_is_not_a_station(client, fake):
    fake.playlists["SQ:1"] = ("P", [])
    r = client.post(f"{L}/playlists/SQ%3A1/items", json={"uri": "x-sonosapi-hls-static:e1"})
    assert r.status_code == 204


def test_add_from_queue_position(client, fake):
    fake.playlists["SQ:1"] = ("P", [])
    fake.external_queue_edit("RINCON_A", [Track("a", None, None, None, 1, "q0", None),
                                          Track("b", None, None, None, 1, "q1", None)])
    r = client.post(f"{L}/playlists/SQ:1/items", json={"group_id": "RINCON_A",
                                                       "queue_position": 1})
    assert r.status_code == 204
    items = client.get(f"{L}/playlists/SQ:1/items").json()["items"]
    assert [i["uri"] for i in items] == ["q1"]


def test_add_body_must_be_exactly_one_form(client, fake):
    fake.playlists["SQ:1"] = ("P", [])
    url = f"{L}/playlists/SQ:1/items"
    both = {"uri": "u", "group_id": "RINCON_A", "queue_position": 0}
    assert client.post(url, json=both).status_code == 422
    assert client.post(url, json={}).status_code == 422
    assert client.post(url, json={"group_id": "RINCON_A"}).status_code == 422
    assert client.post(url, json={"group_id": "RINCON_A", "queue_position": -1}
                       ).status_code == 422


def test_add_to_unknown_playlist_404(client):
    assert client.post(f"{L}/playlists/SQ:9/items", json={"uri": "u"}).status_code == 404


def test_station_enqueue_next_reports_invalid_request_over_ws(client):
    with client.websocket_connect("/api/v1/ws?token=test-token") as ws:
        ws.receive_json()
        r = client.post(Q, json={"uri": "x-sonosapi-stream:s1", "mode": "next"})
        assert r.status_code == 202
        message = ws.receive_json()
    assert message["type"] == "error" and message["error"] == "invalid_request"
    assert message["group_id"] == "RINCON_A"
