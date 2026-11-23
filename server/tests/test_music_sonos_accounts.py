"""Finding the Sonos service account (sid, sn, desc) from favourites (spec §6.3)."""
from roomencore.model import MediaItem
from roomencore.music.sonos_accounts import ServiceAccount, SonosAccounts

DESC = "SA_RINCON52231_X_#Svc52231-0-Token"
URI = "x-rincon-cpcontainer:1006206clibraryplaylist%3Ap.X?sid=204&flags=8300&sn=3"
META = ('<DIDL-Lite><item id="1006206clibraryplaylist%3Ap.X"><dc:title>Mix</dc:title>'
        '<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">'
        f"{DESC}</desc></item></DIDL-Lite>")
WANT = ServiceAccount(204, 3, DESC)


def fav(uri=URI, meta=META) -> MediaItem:
    return MediaItem(id="FV:2/1", title="Mix", subtitle=None, art_url=None, kind="playlist",
                     service="sonos", uri=uri, metadata=meta)


async def test_reads_account_from_favourite(fake, tmp_path):
    fake.favorites = [fav("x-sonosapi-radio:abc?sid=254&sn=0", None), fav()]
    assert await SonosAccounts(fake, tmp_path / "sonos_accounts.json").get(204) == WANT


async def test_no_favourites_is_none(fake, tmp_path):
    assert await SonosAccounts(fake, tmp_path / "sonos_accounts.json").get(204) is None


async def test_second_call_uses_cache_file(fake, tmp_path):
    path = tmp_path / "sonos_accounts.json"
    fake.favorites = [fav()]
    await SonosAccounts(fake, path).get(204)
    fake.favorites = []
    accounts = SonosAccounts(fake, path)
    assert await accounts.get(204) == WANT
    accounts.refresh()
    assert await accounts.get(204) is None


async def test_recents_are_read_after_favourites(fake, tmp_path):
    async def recents():
        return [fav()]
    fake.get_recents = recents
    assert await SonosAccounts(fake, tmp_path / "a.json").get(204) == WANT
