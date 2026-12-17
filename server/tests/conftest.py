import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.model import MediaItem
from roomencore.music.fake import FakeProvider
from roomencore.music.registry import Music
from roomencore.sonos.fake import FakeBackend

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def fake():
    return FakeBackend([("RINCON_A", "Living Room"), ("RINCON_B", "Kitchen"),
                        ("RINCON_C", "Bathroom")])


def _item(id, title, kind, service):
    return MediaItem(id=id, title=title, subtitle="Artist", art_url=None, kind=kind,
                     service=service, uri=f"uri:{id}", metadata=None)


@pytest.fixture
def music():
    apple = FakeProvider(
        "Apple Music",
        [_item("t1", "Love Song", "track", "Apple Music"),
         _item("al1", "Love Album", "album", "Apple Music")],
        albums={"al1": [_item("t1", "Love Song", "track", "Apple Music")]})
    spotify = FakeProvider("Spotify", [_item("s1", "Love Spot", "track", "Spotify")],
                           linkable=True)
    return Music([apple, spotify])


@pytest.fixture
def client(tmp_path, fake, music):
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=fake, music=music)
    app.state.settings_store.set_tidy_queue(False)  # tests keep played rows
    with TestClient(app, headers=AUTH) as c:
        yield c
