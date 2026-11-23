import logging
import stat

from roomencore.logs import RedactToken
from roomencore.music.accounts import SECRET_KEYS, AccountStore


def test_round_trip_survives_new_instance(tmp_path):
    path = tmp_path / "accounts.json"
    AccountStore(path).set("apple", {"user_token": "u" * 20, "storefront": "no"})
    store = AccountStore(path)
    assert store.get("apple") == {"user_token": "u" * 20, "storefront": "no"}
    store.delete("apple")
    assert AccountStore(path).get("apple") == {}


def test_file_mode_is_0600(tmp_path):
    path = tmp_path / "accounts.json"
    AccountStore(path).set("apple", {"user_token": "x"})
    assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_corrupt_file_reads_empty_and_warns_without_content(tmp_path, caplog):
    path = tmp_path / "accounts.json"
    path.write_text("{not json SECRETVALUE")
    with caplog.at_level(logging.WARNING):
        assert AccountStore(path).get("apple") == {}
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert "SECRETVALUE" not in caplog.text


def test_secrets_lists_only_secret_keys(tmp_path):
    store = AccountStore(tmp_path / "a.json")
    store.set("apple", {"user_token": "user-tok-123", "dev_token": "dev-tok-456",
                        "storefront": "no"})
    store.set("spotify", {"refresh_token": "refresh-789", "name": "Erl"})
    assert sorted(store.secrets()) == ["dev-tok-456", "refresh-789", "user-tok-123"]
    assert {"user_token", "dev_token", "refresh_token", "access_token", "key",
            "token"} == SECRET_KEYS


def test_stored_secret_is_redacted_in_logs(tmp_path):
    store = AccountStore(tmp_path / "a.json")
    store.set("apple", {"user_token": "abcdefgh12345"})
    f = RedactToken()
    f.add_secrets(store.secrets)
    rec = logging.LogRecord("x", logging.INFO, "", 0, "got %s and %s",
                            ("abcdefgh12345", 3), None)
    assert f.filter(rec)
    assert rec.getMessage() == "got *** and 3"
    rec = logging.LogRecord("x", logging.INFO, "", 0, "raw abcdefgh12345 end", None, None)
    f.filter(rec)
    assert rec.getMessage() == "raw *** end"


def test_short_secrets_are_not_redacted(tmp_path):
    store = AccountStore(tmp_path / "a.json")
    store.set("x", {"key": "short"})
    f = RedactToken()
    f.add_secrets(store.secrets)
    rec = logging.LogRecord("x", logging.INFO, "", 0, "a short word", None, None)
    f.filter(rec)
    assert rec.getMessage() == "a short word"
