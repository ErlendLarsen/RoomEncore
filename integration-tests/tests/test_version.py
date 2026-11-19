import pytest

from custom_components.roomencore.version import is_older


@pytest.mark.parametrize(("version", "older"), [
    ("0.3.0", True), ("0.3.9", True), ("0.4", False), ("0.4.0", False),
    ("0.4.1", False), ("0.10.0", False), ("1.0.0-beta", False), ("garbage", True),
])
def test_is_older_than_0_4_0(version: str, older: bool) -> None:
    assert is_older(version, "0.4.0") is older
