"""A private queue that vanished while something else played: fall back to the Sonos queue."""
import pytest
from soco.exceptions import SoCoUPnPException

from roomencore.errors import InvalidRequest

from .test_soco_backend import LibrarySpeaker, start

GONE = "x-rincon-queue:RINCON_C#5"


async def away(raises):
    a = LibrarySpeaker("A", "Bathroom", "10.0.0.5")
    a.media_uri = "x-sonosapi-stream:s1"
    a.waiting_queue = GONE
    a.avTransport.SetAVTransportURI = lambda args: a.calls.append(("Set", dict(args)))

    def browse(args):
        queue = dict(args)["ObjectID"]
        if queue == "Q:5" and raises:
            raise SoCoUPnPException("UPnP Error 701 received", "701", "")
        total = {"Q:5": 0, "Q:0": 2}.get(queue, 0)
        return {"Result": "", "TotalMatches": str(total)}

    a.contentDirectory.Browse = browse
    backend, store = await start([a], poll=60)
    a.calls.clear()
    return a, backend, store


def queue_ids(a):
    return {c[1]["QueueID"] for c in a.calls if isinstance(c, tuple) and "QueueID" in c[1]}


@pytest.mark.parametrize("raises", [False, True])
@pytest.mark.parametrize("mode", ["play_now", "next", "end", "replace"])
async def test_enqueue_falls_back_to_q0(raises, mode):
    a, backend, _ = await away(raises)
    try:
        await backend.enqueue("A", "x-sonos-http:t", "<m/>", mode)
        assert queue_ids(a) == {0} and not a.waiting_queue
        assert all(c[1]["CurrentURI"] != GONE for c in a.calls if c[0] == "Set")
    finally:
        await backend.stop()


@pytest.mark.parametrize("raises", [False, True])
async def test_resume_falls_back_to_q0(raises):
    a, backend, _ = await away(raises)
    try:
        await backend.resume_queue("A")
        [uri] = [c[1]["CurrentURI"] for c in a.calls if isinstance(c, tuple) and c[0] == "Set"]
        assert uri == "x-rincon-queue:A#0" and not a.waiting_queue
    finally:
        await backend.stop()


async def test_size_poll_of_a_gone_queue_keeps_the_speaker():
    a, backend, store = await away(raises=True)
    try:
        await backend._refresh(check_queues=True)
        assert store.snapshot().speakers["A"].available and not a.waiting_queue
    finally:
        await backend.stop()


async def test_resume_without_any_queue_is_refused():
    a, backend, _ = await away(raises=True)
    a.contentDirectory.Browse = lambda args: {"Result": "", "TotalMatches": "0"}
    try:
        with pytest.raises(InvalidRequest):
            await backend.resume_queue("A")
    finally:
        await backend.stop()
