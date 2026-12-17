import time

from roomencore.errors import SpeakerError
from roomencore.model import Track

Q = "/api/v1/groups/RINCON_A/queue"


def tracks(n):
    return [Track(f"t{i}", None, None, None, 180, f"u{i}", None) for i in range(n)]


def uris(client):
    return [i["track"]["uri"] for i in client.get(Q).json()["items"]]


def test_get_queue_paginates(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(25))
    data = client.get(Q, params={"offset": 20, "limit": 10}).json()
    assert data["total"] == 25
    assert [i["position"] for i in data["items"]] == [20, 21, 22, 23, 24]


def test_enqueue_next_lands_after_current(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(3))
    assert client.post(f"{Q}/0/play").status_code == 204
    response = client.post(Q, json={"uri": "new", "mode": "next"})
    assert response.status_code == 202
    assert response.json() == {"accepted": True}
    assert uris(client) == ["u0", "new", "u1", "u2"]


def test_enqueue_failure_is_pushed_not_raised(client, fake):
    store = client.app.state.store
    failures = []
    original = store.enqueue_failed
    store.enqueue_failed = lambda *args: (failures.append(args), original(*args))
    fake.fail_next(SpeakerError("timeout"))
    assert client.post(Q, json={"uri": "x", "mode": "end"}).status_code == 202
    assert failures == [("RINCON_A", "speaker_error", "timeout")]


def test_move_reorders(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(3))
    assert client.post(f"{Q}/move", json={"from_position": 0, "to_position": 2}).status_code == 204
    assert uris(client) == ["u1", "u2", "u0"]


def test_remove_position_out_of_range_400(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(2))
    response = client.delete(f"{Q}/2")
    assert response.status_code == 400
    assert response.json()["error"] == "invalid_request"
    assert client.delete(f"{Q}/1").status_code == 204
    assert uris(client) == ["u0"]


def test_resume_returns_to_the_track_even_after_the_queue_shrank(client, fake):
    base = "/api/v1/groups/RINCON_A/queue"
    for i in range(3):
        client.post(base, json={"uri": f"x-fake:{i}", "mode": "end"})
    client.post(f"{base}/2/play")
    client.post(base, json={"uri": "x-sonosapi-stream:s1", "mode": "play_now"})
    group = client.get("/api/v1/state").json()["groups"]["RINCON_A"]
    assert (group["queue_position"], group["resume_position"]) == (None, 2)
    client.delete(f"{base}/2")
    assert client.post(f"{base}/resume").status_code == 204
    assert client.get("/api/v1/state").json()["groups"]["RINCON_A"]["queue_position"] == 1
    client.delete(base)
    assert client.post(f"{base}/resume").status_code == 204  # on the queue: nothing to do
    client.post(base, json={"uri": "x-sonosapi-stream:s1", "mode": "play_now"})
    assert client.post(f"{base}/resume").status_code == 400


def test_resume_follows_its_track_when_earlier_rows_are_removed_or_moved(client, fake):
    base = "/api/v1/groups/RINCON_A/queue"
    for i in range(4):
        client.post(base, json={"uri": f"x-fake:{i}", "mode": "end"})
    client.post(f"{base}/2/play")
    client.post(base, json={"uri": "x-sonosapi-stream:s1", "mode": "play_now"})

    def resume():
        return client.get("/api/v1/state").json()["groups"]["RINCON_A"]["resume_position"]

    client.delete(f"{base}/0")
    assert resume() == 1
    client.post(f"{base}/move", json={"from_position": 0, "to_position": 2})
    assert resume() == 0


def test_clear_played_drops_rows_before_the_current_one(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(5))
    client.post(f"{Q}/3/play")
    assert client.post(f"{Q}/clear-played").status_code == 204
    assert uris(client) == ["u3", "u4"]
    state = client.get("/api/v1/state").json()["groups"]["RINCON_A"]
    assert state["queue_position"] == 0


def test_clear_played_with_nothing_played_changes_nothing(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(3))
    client.post(f"{Q}/0/play")
    assert client.post(f"{Q}/clear-played").status_code == 204
    assert uris(client) == ["u0", "u1", "u2"]


def test_clear_played_outside_the_queue_changes_nothing(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(3))
    assert client.post(f"{Q}/clear-played").status_code == 204
    assert uris(client) == ["u0", "u1", "u2"]


def test_played_songs_leave_the_queue_by_themselves_when_turned_on(client, fake):
    client.app.state.settings_store.set_tidy_queue(True)
    fake.external_queue_edit("RINCON_A", tracks(5))
    client.post(f"{Q}/3/play")
    for _ in range(50):  # the listener works in the background
        if uris(client) == ["u3", "u4"]:
            break
        time.sleep(0.05)
    assert uris(client) == ["u3", "u4"]


def test_clear_queue(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(2))
    assert client.delete(Q).status_code == 204
    assert client.get(Q).json()["total"] == 0


def test_queue_version_in_response_matches_state(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(1))
    version = client.get("/api/v1/state").json()["groups"]["RINCON_A"]["queue_version"]
    assert client.get(Q).json()["queue_version"] == version == 1


def test_queue_limit_validation(client):
    assert client.get(Q, params={"limit": 501}).status_code == 422


def test_enqueue_replace_plays(client, fake):
    fake.external_queue_edit("RINCON_A", tracks(3))
    assert client.post(Q, json={"uri": "r1", "mode": "replace"}).status_code == 202
    group = client.app.state.store.snapshot().groups["RINCON_A"]
    assert uris(client) == ["r1"]
    assert group.playback == "playing" and group.queue_position == 0
