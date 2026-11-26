import copy
import json

from roomencore.openapi_export import OUT, openapi_dict, render


def _mask(spec: dict) -> dict:
    spec = copy.deepcopy(spec)
    spec["info"]["version"] = "x"
    return spec


def test_openapi_is_fresh(tmp_path):
    on_disk = _mask(json.loads(OUT.read_text()))
    # round-trip through JSON so in-memory tuples compare equal to on-disk lists
    built = _mask(json.loads(render(openapi_dict(tmp_path))))
    assert on_disk == built, (
        "docs/api/openapi.json is stale: run uv run python -m roomencore.openapi_export"
    )


def test_openapi_ignores_version(tmp_path):
    spec = openapi_dict(tmp_path)
    other = copy.deepcopy(spec)
    other["info"]["version"] = "9.9.9"
    assert _mask(other) == _mask(spec)


def test_render_is_stable(tmp_path):
    d = openapi_dict(tmp_path)
    out = render(d)
    assert out == render(json.loads(out))
    assert out.endswith("}\n")
