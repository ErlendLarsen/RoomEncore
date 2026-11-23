from roomencore.music.play import play_ref
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry
from roomencore.state import SourceStarted, StateStore


async def _events(fake, mode, ref="fake:track:t1", context=None):
    store = StateStore()
    await fake.start(store)
    reg = Registry()
    reg.add(FakeProvider("fake"))
    async with store.subscribe() as sub:
        run = await play_ref(fake, store, reg, "RINCON_A", ref, mode, context)
        await run()
        return [e for e in sub._events if isinstance(e, SourceStarted)]


async def test_play_now_emits_source_started(fake):
    assert await _events(fake, "play_now") == [
        SourceStarted("RINCON_A", "fake:track:t1", "x-fake:t1")]


async def test_context_emits_the_container(fake):
    events = await _events(fake, "replace", "fake:track:t2", "fake:playlist:p1")
    assert events == [SourceStarted("RINCON_A", "fake:playlist:p1", "x-fake:p1")]


async def test_end_does_not_emit(fake):
    assert await _events(fake, "end") == []
