"""A failed enqueue says which item failed, without tokens or DIDL."""
from roomencore.errors import SpeakerError
from roomencore.music.play import safe_uri

Q = "/api/v1/groups/RINCON_A/queue"


def test_uri_enqueue_failure_names_the_item(client, fake, caplog):
    fake.fail_next(SpeakerError("UPnP Error 402"))
    body = {"uri": "https://host.example/a.mp3?token=SECRET", "metadata": "<DIDL-Lite/>",
            "mode": "end"}
    assert client.post(Q, json=body).status_code == 202
    assert "uri=https://host.example/a.mp3" in caplog.text
    assert "mode=end" in caplog.text and "UPnP Error 402" in caplog.text
    assert "SECRET" not in caplog.text and "DIDL" not in caplog.text


def test_safe_uri_keeps_speaker_ids_and_drops_url_secrets():
    speaker = "x-sonosapi-stream:s1?sid=333&flags=1"
    assert safe_uri(speaker) == speaker
    wrapped = "aac://https://u:pw@host.example/s?key=SECRET"
    assert safe_uri(wrapped) == "aac://https://host.example/s"


def test_safe_uri_sees_a_percent_encoded_web_address():
    uri = "x-sonos-http:https%3a%2f%2fu%3apw%40host.example%2fa.mp3%3ftoken%3dSECRET?sid=1"
    assert safe_uri(uri) == "x-sonos-http:https://host.example/a.mp3"
    twice = "x-sonos-http:https%253a%252f%252fhost.example%252fa%253fk%253dSECRET"
    assert safe_uri(twice) == "x-sonos-http:https://host.example/a"
    track = "x-sonos-spotify:spotify%3atrack%3a1?sid=12"
    assert safe_uri(track) == track
