"""Wiring done in __main__."""

import pytest
import uvicorn

from roomencore import __main__ as main_module


@pytest.mark.parametrize("env, ha, fallback", [("se", "de", "se"), (None, "de", "de")])
def test_settings_country_wins_for_apple_and_provider(tmp_path, monkeypatch, env, ha, fallback):
    monkeypatch.setenv("ROOMENCORE_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("ROOMENCORE_FAKE", raising=False)
    monkeypatch.setenv("SUPERVISOR_TOKEN", "t")
    if env:
        monkeypatch.setenv("ROOMENCORE_COUNTRY", env)
    else:
        monkeypatch.delenv("ROOMENCORE_COUNTRY", raising=False)

    async def country(_token):
        return ha

    seen, apps = {}, []
    real_catalog, real_app = main_module.AppleCatalog, main_module.create_app

    def catalog(storefront):
        seen["apple"] = storefront
        return real_catalog(storefront)

    def build(*args):
        seen["provider"] = args[-1]
        return {}

    def create(*args, **kwargs):
        apps.append(real_app(*args, **kwargs))
        return apps[0]

    monkeypatch.setattr(main_module, "core_country", country)
    monkeypatch.setattr(main_module, "configure_logging", lambda _: None)
    monkeypatch.setattr(main_module, "AppleCatalog", catalog)
    monkeypatch.setattr(main_module, "real_build", build)
    monkeypatch.setattr(main_module, "create_app", create)
    monkeypatch.setattr(uvicorn, "run", lambda *a, **k: None)
    main_module.main()

    assert [seen[n]() for n in ("apple", "provider")] == [fallback] * 2
    apps[0].state.settings_store.set_country("no")
    assert [seen[n]() for n in ("apple", "provider")] == ["no"] * 2
