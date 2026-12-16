"""M7 spike: how generic Sonos music services play. Throwaway, run by hand.

Run in spike/:  uv run python m7_services.py <command> [options]
  speakers
  link-begin    --service NAME
  link-complete --service NAME
  find          --service NAME [--item ID | --category C --term T] [--meta]
  play          --ip IP --service NAME --item ID --kind station|track|album [--sn N] [--title T] [--scheme http|hls]
  playlist-test --ip IP --service NAME --item ID [--sn N] [--scheme http|hls]
"""
import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

import soco
from soco.data_structures import to_didl_string
from soco.music_services import MusicService
from soco.music_services.token_store import JsonFileTokenStore

TOKENS = Path(__file__).parent / ".tokens"
EXTENSIONS = {"audio/mpeg": ".mp3", "audio/mp4": ".mp4", "audio/aac": ".mp4"}
CLASSES = {
    "station": "object.item.audioItem.audioBroadcast",
    "track": "object.item.audioItem.musicTrack",
    "album": "object.container.album.musicAlbum",
}
TEST_VOLUME = 10
PLAYLIST_TITLE = "roomencore spike test"


# --- pure builders ---

def encode(item_id: str) -> str:
    return re.sub(r"%[0-9A-F]{2}", lambda m: m.group(0).lower(), quote(item_id, safe=""))


def build_uri(kind: str, item_id: str, sid: int, sn: int, mime: str = "",
              scheme: str = "http") -> str:
    q = encode(item_id)
    if kind == "track" and scheme == "hls":
        return f"x-sonosapi-hls-static:{q}?sid={sid}&flags=8232&sn={sn}"
    if kind == "station":
        return f"x-sonosapi-stream:{q}?sid={sid}&flags=8224&sn={sn}"
    if kind == "track":
        return f"x-sonos-http:{q}{EXTENSIONS.get(mime, '')}?sid={sid}&flags=8224&sn={sn}"
    return f"x-rincon-cpcontainer:1004206c{q}?sid={sid}&flags=8300&sn={sn}"


def build_desc(sid: int, anonymous: bool) -> str:
    service_type = sid * 256 + 7
    if anonymous:
        return f"SA_RINCON{service_type}_"
    return f"SA_RINCON{service_type}_X_#Svc{service_type}-0-Token"


def build_didl(kind: str, item_id: str, sid: int, anonymous: bool, title: str) -> str:
    prefix = {"station": "10092020", "track": "10032020", "album": "1004206c"}[kind]
    return (
        '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" '
        'xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" '
        'xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">'
        f'<item id="{prefix}{encode(item_id)}" parentID="-1" restricted="true">'
        f"<dc:title>{escape(title)}</dc:title><upnp:class>{CLASSES[kind]}</upnp:class>"
        '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">'
        f"{build_desc(sid, anonymous)}</desc></item></DIDL-Lite>"
    )


# --- helpers ---

def redact(text: str) -> str:
    """Keep tokens and keys out of anything printed."""
    try:
        stored = json.loads((TOKENS / "tokens.json").read_text())
    except (OSError, ValueError):
        stored = {}

    def walk(value):
        if isinstance(value, dict):
            value = list(value.values())
        if isinstance(value, list):
            for v in value:
                yield from walk(v)
        elif isinstance(value, str) and len(value) > 7:
            yield value

    for secret in walk(stored):
        text = text.replace(secret, "***")
    return re.sub(r"(?i)((authToken|privateKey|token|key)>)[^<]+", r"\1***", text)


def report(what: str, exc: BaseException) -> None:
    code = getattr(exc, "error_code", None)
    upnp = f" [UPnP {code}]" if code else ""
    print(f"ERROR {what}: {type(exc).__name__}{upnp}: {redact(str(exc))[:800]}")


def any_speaker(ip: str | None):
    if ip:
        return soco.SoCo(ip)
    found = soco.discover(timeout=8)
    if not found:
        sys.exit("no speakers found; pass --ip")
    return next(iter(found))


def service(name: str, ip: str | None) -> MusicService:
    TOKENS.mkdir(exist_ok=True)
    store = JsonFileTokenStore(str(TOKENS / "tokens.json"))
    return MusicService(name, token_store=store, device=any_speaker(ip))


def link_file(name: str) -> Path:
    return TOKENS / f"link_{re.sub(r'[^A-Za-z0-9]+', '_', name)}.json"


def media_metadata(ms: MusicService, item_id: str) -> dict:
    try:
        return ms.get_media_metadata(item_id) or {}
    except Exception as exc:  # noqa: BLE001
        report(f"get_media_metadata({item_id})", exc)
        return {}


def key_tree(value, prefix: str = "") -> list[str]:
    """Key names only; values may hold signed URLs."""
    if not isinstance(value, dict):
        return []
    out = []
    for k, v in value.items():
        out.append(prefix + k)
        out += key_tree(v, f"{prefix}{k}.")
    return out


# --- commands ---

def cmd_speakers(args) -> None:
    for sp in sorted(soco.discover(timeout=8) or [], key=lambda s: s.player_name):
        try:
            print(f"{sp.player_name}\t{sp.ip_address}\tvolume={sp.volume}")
        except Exception as exc:  # noqa: BLE001
            report(sp.ip_address, exc)


def cmd_link_begin(args) -> None:
    ms = service(args.service, args.ip)
    print("auth_type:", ms.auth_type)
    url = ms.begin_authentication()
    link_file(args.service).write_text(json.dumps(
        {"code": ms.link_code, "device_id": ms.link_device_id}))
    print("URL:", url)


def cmd_link_complete(args) -> None:
    saved = json.loads(link_file(args.service).read_text())
    service(args.service, args.ip).complete_authentication(saved["code"], saved["device_id"])
    link_file(args.service).unlink()
    print("linked")


def cmd_find(args) -> None:
    ms = service(args.service, args.ip)
    print(f"service_id={ms.service_id} auth_type={ms.auth_type}")
    try:
        print("search categories:", ms.available_search_categories)
    except Exception as exc:  # noqa: BLE001
        report("search categories", exc)
    if args.term is not None:
        if not args.category:
            sys.exit("--term needs --category")
        found = ms.search(args.category, args.term, 0, args.count)
    else:
        found = ms.get_metadata(item=args.item, index=0, count=args.count)
    for raw in found:
        meta = raw.metadata
        nested = meta.get("track_metadata") or meta.get("stream_metadata")
        info = getattr(nested, "metadata", None) or {}
        item_id = meta.get("id") or raw.item_id
        art = info.get("album_art_uri") or info.get("logo") or meta.get("album_art_uri")
        print(f"id={item_id}\titem_type={meta.get('item_type')}\ttitle={meta.get('title')}"
              f"\tmime={meta.get('mime_type')}\tart={art}")
        if args.meta:
            print("   metadata keys:", ", ".join(key_tree(media_metadata(ms, item_id))) or "-")


def check_idle(sp) -> None:
    if sum(m.is_visible for m in sp.group.members) > 1:
        sys.exit("refusing: the speaker is grouped, others would play at their own volume")
    state = sp.get_current_transport_info()["current_transport_state"]
    if state in ("PLAYING", "TRANSITIONING"):
        sys.exit(f"refusing: the speaker is already {state}")


def enqueue(sp, uri: str, didl: str) -> int:
    """Append to the queue; returns the number added (the returned position is unreliable)."""
    res = sp.avTransport.AddURIToQueue([
        ("InstanceID", 0), ("EnqueuedURI", uri), ("EnqueuedURIMetaData", didl),
        ("DesiredFirstTrackNumberEnqueued", 0), ("EnqueueAsNext", 0)])
    return int(res["NumTracksAdded"])


def queue_uris(sp) -> list[str]:
    uris: list[str] = []
    while True:
        batch = sp.get_queue(start=len(uris), max_items=10000)
        uris += [item.resources[0].uri if item.resources else "" for item in batch]
        if not batch or len(uris) >= batch.total_matches:
            return uris


def find_added(before: list[str], after: list[str], count: int) -> list[tuple[int, str]] | None:
    """(0-based position, URI) of the entries that are new in after, or None if unsure."""
    old = set(before)
    new = [(i, u) for i, u in enumerate(after) if u not in old]
    if len(new) != count or [u for u in after if u in old] != before:
        return None
    return new


def queue_and_play(sp, uri: str, didl: str, queued: dict) -> None:
    """Append to the queue and play it; positions come from the queue itself, not the reply."""
    queued["before"] = before = queue_uris(sp)
    count = enqueue(sp, uri, didl)
    entries = find_added(before, queue_uris(sp), count)
    if not entries:
        print(f"cannot tell which queue entries are ours ({count} reported added); "
              "playing nothing, removing nothing. Check the queue by hand.")
        return
    queued["entries"] = entries
    print("queued at positions", [i + 1 for i, _ in entries])
    sp.play_from_queue(entries[0][0])
    current = sp.get_current_track_info().get("uri")
    ours = current in [u for _, u in entries]
    print("current track is ours:" if ours else "WARNING: current track is NOT ours:",
          redact(str(current)))


def remove_added(sp, queued: dict) -> None:
    entries = queued["entries"]
    if not entries:
        return
    now = queue_uris(sp)
    if any(i >= len(now) or now[i] != u for i, u in entries):
        print("queue moved; removing nothing. Remove the test entry by hand.")
        return
    for i, _ in reversed(entries):
        sp.avTransport.RemoveTrackRangeFromQueue([
            ("InstanceID", 0), ("UpdateID", 0),
            ("StartingIndex", i + 1), ("NumberOfTracks", 1)])
        print("removed queue entry at position", i + 1)


def watch(sp, seconds: float) -> None:
    time.sleep(seconds)
    print("state:", sp.get_current_transport_info()["current_transport_state"])
    track = sp.get_current_track_info()
    for key in ("title", "artist", "album", "duration", "position", "uri", "album_art"):
        print(f"  {key}: {track.get(key)}")


def halt(sp) -> None:
    try:
        sp.pause()
    except Exception as exc:  # noqa: BLE001  (live streams may refuse pause)
        report("pause", exc)
        try:
            sp.stop()
        except Exception as exc2:  # noqa: BLE001
            report("stop", exc2)


def is_stopped(sp) -> bool:
    try:
        state = sp.get_current_transport_info()["current_transport_state"]
    except Exception as exc:  # noqa: BLE001
        report("transport state", exc)
        return False
    return state not in ("PLAYING", "TRANSITIONING")


def with_test_volume(sp, seconds: float, start) -> None:
    """Run start(added) at low volume, then pause, remove what it queued, restore volume.

    If playback cannot be confirmed stopped, leave the queue and the test volume as they are.

    start fills `queued` if it uses the queue.
    """
    volume = sp.volume
    print(f"volume {volume} -> {TEST_VOLUME}, muted={sp.mute}")
    queued: dict = {"before": None, "entries": []}
    stopped = False
    try:
        sp.volume = TEST_VOLUME
        try:
            start(queued)
            watch(sp, seconds)
        finally:
            halt(sp)
            stopped = is_stopped(sp)
            if queued["before"] is not None:
                try:
                    if stopped:
                        remove_added(sp, queued)
                    same = queue_uris(sp) == queued["before"]
                    print("queue equals the snapshot" if same
                          else "WARNING: queue differs from the snapshot; check it by hand")
                except Exception as exc:  # noqa: BLE001
                    report("queue cleanup (check the queue by hand)", exc)
    finally:
        if stopped:
            sp.volume = volume
            print("volume restored to", volume)
        else:
            print(f"WARNING: not confirmed stopped; volume left at {TEST_VOLUME} and queue "
                  f"untouched. Stop it, then restore volume {volume} by hand.")


def ref(args, kind: str) -> tuple[str, str]:
    """(uri, DIDL). Only a track looks anything up: the mime type picks the extension."""
    ms = service(args.service, args.ip)
    sid = int(ms.service_id)
    mime = ""
    if kind == "track":
        meta = media_metadata(ms, args.item)
        mime = meta.get("mimeType") or ""
        print("mime:", mime or "-", "| metadata keys:", ", ".join(key_tree(meta)) or "-")
    uri = build_uri(kind, args.item, sid, args.sn, mime, args.scheme)
    didl = build_didl(kind, args.item, sid, ms.auth_type == "Anonymous", args.title)
    print("URI: ", uri)
    print("DIDL:", didl)
    return uri, didl


def cmd_play(args) -> None:
    sp = soco.SoCo(args.ip)
    check_idle(sp)
    uri, didl = ref(args, args.kind)

    def start(queued) -> None:
        if args.kind == "station":
            sp.play_uri(uri, didl)
        else:
            queue_and_play(sp, uri, didl, queued)

    with_test_volume(sp, args.seconds, start)


def cmd_playlist_test(args) -> None:
    sp = soco.SoCo(args.ip)
    check_idle(sp)
    uri, didl = ref(args, "track")
    playlist = sp.create_sonos_playlist(PLAYLIST_TITLE)
    print("created test playlist", playlist.item_id)
    try:
        response, _ = sp.music_library._music_lib_search(playlist.item_id, 0, 1)
        sp.avTransport.AddURIToSavedQueue([
            ("InstanceID", 0), ("UpdateID", response["UpdateID"]),
            ("ObjectID", playlist.item_id), ("EnqueuedURI", uri),
            ("EnqueuedURIMetaData", didl), ("AddAtIndex", 4294967295)])
        print("added the item to the playlist")

        def start(queued) -> None:
            queue_and_play(sp, playlist.resources[0].uri, to_didl_string(playlist), queued)

        with_test_volume(sp, args.seconds, start)
    finally:
        sp.remove_sonos_playlist(playlist)
        print("deleted test playlist")


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = top.add_subparsers(dest="command", required=True)

    def command(name, fn, *, svc=True, ip=False):
        p = sub.add_parser(name)
        p.set_defaults(fn=fn)
        if svc:
            p.add_argument("--service", required=True)
            p.add_argument("--ip", required=ip)
        return p

    command("speakers", cmd_speakers, svc=False)
    command("link-begin", cmd_link_begin)
    command("link-complete", cmd_link_complete)
    find = command("find", cmd_find)
    find.add_argument("--item", default="root")
    find.add_argument("--category")
    find.add_argument("--term")
    find.add_argument("--count", type=int, default=20)
    find.add_argument("--meta", action="store_true")
    for name, fn in (("play", cmd_play), ("playlist-test", cmd_playlist_test)):
        p = command(name, fn, ip=True)
        p.add_argument("--item", required=True)
        p.add_argument("--sn", type=int, default=0)
        p.add_argument("--scheme", choices=("http", "hls"), default="http", help="track only")
        p.add_argument("--title", default="spike")
        p.add_argument("--seconds", type=float, default=12)
        if name == "play":
            p.add_argument("--kind", required=True, choices=list(CLASSES))
    return top


def main() -> None:
    os.umask(0o077)  # token and link files are private
    args = parser().parse_args()
    try:
        args.fn(args)
    except Exception as exc:  # noqa: BLE001
        report(args.command, exc)
        sys.exit(1)


if __name__ == "__main__":
    main()
