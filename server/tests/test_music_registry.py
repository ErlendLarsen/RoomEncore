import pytest

from roomencore.errors import NotSupported, ProviderNotConnected
from roomencore.music.model import Capability
from roomencore.music.providers.base import ProviderBase
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry


def test_providers_ordered_apple_spotify_sonos_then_others():
    reg = Registry()
    for pid in ["fake", "sonos", "spotify", "apple"]:
        reg.add(FakeProvider(id=pid, name=pid))
    assert [p.id for p in reg.providers()] == ["apple", "spotify", "sonos", "fake"]


def test_get_missing_provider_raises_not_connected():
    with pytest.raises(ProviderNotConnected):
        Registry().get("x")


def test_require_missing_capability_raises_not_supported():
    reg = Registry()
    reg.add(FakeProvider(caps={Capability.SEARCH}))
    assert reg.require("fake:track:1", Capability.SEARCH).id == "fake"
    with pytest.raises(NotSupported):
        reg.require("fake:track:1", Capability.STATIONS)
    with pytest.raises(NotSupported):
        reg.require("fake", Capability.STATIONS)


def test_set_slot_replaces_and_remove_drops():
    reg = Registry()
    first = FakeProvider()
    second = FakeProvider()
    reg.add(first)
    reg.set_slot("fake", second)
    assert reg.get("fake") is second
    assert len(reg.providers()) == 1
    reg.remove("fake")
    with pytest.raises(ProviderNotConnected):
        reg.for_ref("fake:track:t1")


def test_ref_for_uri_asks_providers():
    reg = Registry()
    reg.add(FakeProvider())
    assert reg.ref_for_uri("x-fake:t1") == "fake:track:t1"
    assert reg.ref_for_uri("x-other:1") is None


async def test_provider_base_raises_not_supported():
    base = ProviderBase()
    assert base.status() == "connected"
    with pytest.raises(NotSupported):
        await base.search("q", ["track"], 10)
    with pytest.raises(NotSupported):
        await base.reorder_playlist("x:playlist:1", [])


async def test_fake_playlist_children_carry_entry_ids_and_counts_calls():
    fake = FakeProvider()
    page = await fake.children("fake:playlist:p1")
    assert [i.entry_id for i in page.items] == ["e1", "e2", "e3", "e4"]
    assert fake.calls["children"] == 1
    target = await fake.sonos_target("fake:track:t1")
    assert target.uri == "x-fake:t1"
    assert (await fake.sonos_target("fake:station:s1")).how == "set_uri"


async def test_fake_status_and_failure():
    fake = FakeProvider(fail=RuntimeError("boom"))
    fake.set_status("needs_reconnect")
    assert fake.status() == "needs_reconnect"
    with pytest.raises(RuntimeError):
        await fake.search("q", ["track"], 10)
