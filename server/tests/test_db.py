import json
import sqlite3

from roomencore.automations.store import AutomationStore
from roomencore.db import MIGRATIONS, open_db
from roomencore.scenes.store import SceneStore


def test_db_migrates_room_keys(tmp_path):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.execute("CREATE TABLE schema_version (version INTEGER NOT NULL)")
    for version, sql in enumerate(MIGRATIONS[:-3], start=1):
        old.execute(sql)
        old.execute("INSERT INTO schema_version (version) VALUES (?)", (version,))
    scene = {"rooms": [{"room_id": "RINCON_room", "volume": 20}],
             "coordinator_room_id": "RINCON_room", "source": None, "shuffle": False,
             "repeat": "off", "crossfade": None, "sleep_timer_min": None}
    automation = {"enabled": True, "cooldown_s": 0,
                  "triggers": [{"type": "playback", "room": "RINCON_room", "playing": True}],
                  "conditions": [{"type": "room_playing", "room": "RINCON_room", "playing": True}],
                  "actions": [{"type": "pause", "rooms": ["RINCON_room"]}]}
    old.execute("INSERT INTO scenes VALUES ('s', 'Evening room', ?)", (json.dumps(scene),))
    old.execute("INSERT INTO automations VALUES ('a', 'Pause', ?)", (json.dumps(automation),))
    old.execute("INSERT INTO plays (at, ref, kind, title, provider, group_id, rooms, origin)"
                " VALUES (1, 'r', 'track', 't', 'p', 'g', '[\"RINCON_room\"]', 'external')")
    old.commit()
    old.close()

    conn = open_db(path)
    sc = conn.execute("SELECT body FROM scenes").fetchone()[0]
    au = conn.execute("SELECT body FROM automations").fetchone()[0]
    assert '"speakers":' in sc and '"speaker_id":' in sc and '"coordinator_speaker_id":' in sc
    assert '"room' not in sc and "RINCON_room" in sc
    for token in ('"speaker": "RINCON_room"', '"speakers": ["RINCON_room"]', '"speaker_playing"'):
        assert token in au
    assert '"room' not in au
    assert conn.execute("SELECT speakers FROM plays").fetchone()[0] == '["RINCON_room"]'

    listed = SceneStore(conn).list()[0]
    assert listed.speakers[0].speaker_id == "RINCON_room"
    assert listed.coordinator_speaker_id == "RINCON_room"
    assert AutomationStore(conn, registry=None).list()[0].actions[0]["speakers"] == ["RINCON_room"]
