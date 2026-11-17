import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.sonos.fake import FakeBackend

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def fake():
    return FakeBackend([("RINCON_A", "Living Room"), ("RINCON_B", "Kitchen"),
                        ("RINCON_C", "Bathroom")])


@pytest.fixture
def client(tmp_path, fake):
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=fake)
    with TestClient(app, headers=AUTH) as c:
        yield c
