import time

URL = "/api/v1/automations"
DRAFT = {
    "name": "Evening",
    "triggers": [{"type": "time", "at": "19:00", "weekdays": []}],
    "conditions": [],
    "actions": [{"type": "wait", "seconds": 0}],
}


def _wait_for_run(client, aid, tries=50):
    for _ in range(tries):
        runs = client.get(f"{URL}/{aid}/runs").json()
        if runs:
            return runs
        time.sleep(0.02)
    return []


def test_crud_round_trip(client):
    created = client.post(URL, json=DRAFT)
    assert created.status_code == 201
    aid = created.json()["id"]
    assert client.get(f"{URL}/{aid}").json()["name"] == "Evening"
    listed = client.get(URL).json()
    assert [a["id"] for a in listed] == [aid] and listed[0]["last_run"] is None
    updated = client.put(f"{URL}/{aid}", json={**DRAFT, "name": "Night", "cooldown_s": 5})
    assert updated.status_code == 200 and updated.json()["cooldown_s"] == 5
    assert client.delete(f"{URL}/{aid}").status_code == 204
    assert client.get(f"{URL}/{aid}").status_code == 404


def test_invalid_draft_is_400(client):
    assert client.post(URL, json={**DRAFT, "actions": []}).status_code == 400
    bad = {**DRAFT, "triggers": [{"type": "sun", "event": "noon"}]}
    assert client.post(URL, json=bad).status_code == 400


def test_run_is_202_and_logged(client):
    aid = client.post(URL, json=DRAFT).json()["id"]
    response = client.post(f"{URL}/{aid}/run")
    assert response.status_code == 202
    runs = _wait_for_run(client, aid)
    assert runs and runs[0]["ok"] is True and runs[0]["trigger"] == "manual"
    assert client.get(URL).json()[0]["last_run"]["ok"] is True


def test_runs_include_skip_rows(client):
    aid = client.post(URL, json=DRAFT).json()["id"]
    client.app.state.automations.add_skip(aid, "time", "cooldown, 5 s left", time.time())
    row = client.get(f"{URL}/{aid}/runs").json()[0]
    assert row["skipped"] == "cooldown, 5 s left" and row["trigger"] == "time"


def test_unknown_id_is_404(client):
    for method, path in [("get", ""), ("delete", ""), ("post", "/run"), ("get", "/runs")]:
        assert getattr(client, method)(f"{URL}/nope{path}").status_code == 404
    assert client.put(f"{URL}/nope", json=DRAFT).status_code == 404
    assert client.put(f"{URL}/nope/enabled", json={"enabled": False}).status_code == 404


def test_set_enabled(client):
    aid = client.post(URL, json=DRAFT).json()["id"]
    response = client.put(f"{URL}/{aid}/enabled", json={"enabled": False})
    assert response.status_code == 200 and response.json()["enabled"] is False
    assert client.get(f"{URL}/{aid}").json()["enabled"] is False


def test_catalog_lists_every_type(client):
    cat = client.get(f"{URL}/catalog").json()
    triggers = {t["type"]: t for t in cat["triggers"]}
    assert set(triggers) == {"time", "sun", "playback", "volume_above", "source", "track",
                             "playlist", "manual"}
    assert triggers["sun"]["needs_location"] is True
    assert triggers["time"]["needs_location"] is False
    assert {c["type"] for c in cat["conditions"]} == {"time_window", "weekdays", "speaker_playing"}
    actions = {a["type"]: a for a in cat["actions"]}
    assert {"play_scene", "set_volume", "run_automation", "wait"} <= set(actions)
    assert "restore_grouping" in actions
    assert actions["ungroup"]["fields"][0]["required"] is False
    field = actions["set_volume"]["fields"][0]
    assert field == {"name": "speakers", "kind": "speakers", "required": True, "label": "Speakers"}


def test_run_without_backend_is_503(tmp_path):
    from fastapi.testclient import TestClient

    from roomencore.app import create_app
    from roomencore.config import Settings

    from .conftest import AUTH, TOKEN
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN))
    with TestClient(app, headers=AUTH) as c:
        aid = c.post(URL, json=DRAFT).json()["id"]
        assert c.post(f"{URL}/{aid}/run").status_code == 503


def test_duplicate_is_201_disabled_copy(client):
    orig = client.post(URL, json={**DRAFT, "enabled": True, "cooldown_s": 9}).json()
    res = client.post(f"{URL}/{orig['id']}/duplicate")
    assert res.status_code == 201
    copy = res.json()
    assert copy["id"] != orig["id"] and copy["name"] == "Evening copy"
    assert copy["enabled"] is False and copy["cooldown_s"] == 9
    assert copy["triggers"] == orig["triggers"] and copy["actions"] == orig["actions"]
    assert client.get(f"{URL}/{orig['id']}").json()["enabled"] is True
    again = client.post(f"{URL}/{orig['id']}/duplicate").json()
    assert again["id"] not in (orig["id"], copy["id"])


def test_duplicate_unknown_is_404(client):
    assert client.post(f"{URL}/nope/duplicate").status_code == 404


def test_test_draft_returns_result_and_logs_nothing(client):
    r = client.post(f"{URL}/test", json=DRAFT)
    assert r.status_code == 200
    body = r.json()
    assert body["done"] is True and body["ok"] is True and body["would_run"] is True
    assert body["conditions"] == []
    assert client.get(URL).json() == []


def test_test_draft_bad_is_400(client):
    assert client.post(f"{URL}/test", json={**DRAFT, "actions": []}).status_code == 400


def test_test_draft_with_saved_id_refuses_self_run(client):
    aid = client.post(URL, json=DRAFT).json()["id"]
    loop = {**DRAFT, "id": aid, "actions": [{"type": "run_automation", "automation_id": aid}]}
    body = client.post(f"{URL}/test", json=loop).json()
    assert body["ok"] is False and "itself" in body["error"]
    assert client.get(f"{URL}/{aid}/runs").json() == []


def test_test_saved(client):
    aid = client.post(URL, json=DRAFT).json()["id"]
    r = client.post(f"{URL}/{aid}/test")
    assert r.status_code == 200 and r.json()["ok"] is True
    assert client.get(f"{URL}/{aid}/runs").json() == []


def test_test_saved_unknown_is_404(client):
    assert client.post(f"{URL}/nope/test").status_code == 404


def test_update_without_enabled_keeps_it(client):
    aid = client.post(URL, json={**DRAFT, "enabled": False}).json()["id"]
    saved = client.put(f"{URL}/{aid}", json={**DRAFT, "name": "Renamed"}).json()
    assert saved["enabled"] is False
    assert client.put(f"{URL}/{aid}", json={**DRAFT, "enabled": True}).json()["enabled"] is True


def test_test_unsaved_draft_does_not_borrow_saved_draft_id(client):
    aid = client.post(URL, json={**DRAFT, "name": "Draft"}).json()["id"]
    loop = {**DRAFT, "actions": [{"type": "run_automation", "automation_id": aid}]}
    body = client.post(f"{URL}/test", json=loop).json()
    assert body["ok"] is True, body
