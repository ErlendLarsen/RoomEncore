import json

from roomencore.config import Settings, tls_files


def test_addon_options_resolve_cert_under_ssl(tmp_path):
    options = tmp_path / "options.json"
    options.write_text(json.dumps({"certfile": "fullchain.pem", "keyfile": "privkey.pem"}))
    s = Settings.from_env({}, options_path=options, ssl_dir=tmp_path / "ssl")
    assert s.certfile == tmp_path / "ssl" / "fullchain.pem"
    assert s.keyfile == tmp_path / "ssl" / "privkey.pem"


def test_env_cert_paths(tmp_path):
    s = Settings.from_env({"ROOMENCORE_CERTFILE": "/c.pem", "ROOMENCORE_KEYFILE": "/k.pem"},
                          options_path=tmp_path / "missing.json")
    assert (str(s.certfile), str(s.keyfile)) == ("/c.pem", "/k.pem")


def test_https_off_when_cert_missing(tmp_path):
    s = Settings(certfile=tmp_path / "nope.pem", keyfile=tmp_path / "k.pem")
    assert tls_files(s) is None


def test_https_on_when_both_files_exist(tmp_path):
    (tmp_path / "c.pem").write_text("c")
    (tmp_path / "k.pem").write_text("k")
    s = Settings(certfile=tmp_path / "c.pem", keyfile=tmp_path / "k.pem")
    assert tls_files(s) == (tmp_path / "c.pem", tmp_path / "k.pem")


def test_web_dir_from_env(tmp_path):
    s = Settings.from_env({"ROOMENCORE_WEB_DIR": str(tmp_path)}, options_path=tmp_path / "x")
    assert s.web_dir == tmp_path


def test_country_from_addon_options(tmp_path):
    options = tmp_path / "options.json"
    options.write_text(json.dumps({"country": "GB"}))
    assert Settings.from_env({}, options_path=options).country == "gb"
    assert Settings.from_env({"ROOMENCORE_COUNTRY": "NO"}, options_path=options).country == "no"
    assert Settings.from_env({}, options_path=tmp_path / "x").country is None


def test_country_unset_is_none(tmp_path):
    assert Settings.from_env({}, options_path=tmp_path / "x").country is None


def test_country_option_overrides(tmp_path):
    options = tmp_path / "options.json"
    options.write_text(json.dumps({"country": "SE"}))
    assert Settings.from_env({}, options_path=options).country == "se"


def test_smapi_services_default_and_env(tmp_path):
    x = tmp_path / "x"
    assert Settings.from_env({}, options_path=x).smapi_services == ("Spotify",)
    env = {"ROOMENCORE_SMAPI_SERVICES": " Spotify, ,Apple Music,Deezer "}
    assert Settings.from_env(env, options_path=x).smapi_services == ("Spotify", "Deezer")
    env = {"ROOMENCORE_SMAPI_SERVICES": ""}
    assert Settings.from_env(env, options_path=x).smapi_services == ()
