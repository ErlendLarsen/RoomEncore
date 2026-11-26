"""Export the OpenAPI spec to docs/api/openapi.json.

Run: uv run python -m roomencore.openapi_export
"""
import json
import tempfile
import warnings
from pathlib import Path

from roomencore.app import create_app
from roomencore.config import Settings

OUT = Path(__file__).parents[3] / "docs" / "api" / "openapi.json"


def openapi_dict(data_dir: Path) -> dict:
    app = create_app(Settings(data_dir=data_dir, token="docs"))
    with warnings.catch_warnings():
        # /health is GET+HEAD, which makes FastAPI warn about a duplicate operation id.
        warnings.simplefilter("ignore", UserWarning)
        spec = app.openapi()
    return _pin_multi_method_ids(spec)


def _pin_multi_method_ids(spec: dict) -> dict:
    # A route with several methods (GET+HEAD /health) gets an operationId and schema title
    # named after whichever method set iteration yields first, which varies per process
    # (hash randomisation). Name each operation after its own method so the output is stable.
    for item in spec["paths"].values():
        methods = list(item)
        if len(methods) < 2:
            continue
        base = {m: item[m].get("operationId", "") for m in methods}
        if len(set(base.values())) == len(methods):
            continue
        for m in methods:
            op = item[m]
            stem, _, old = op["operationId"].rpartition("_")
            op["operationId"] = f"{stem}_{m}"
            text = json.dumps(op).replace(f"{old.capitalize()}\"", f"{m.capitalize()}\"")
            item[m] = json.loads(text)
    return spec


def render(spec: dict) -> str:
    return json.dumps(spec, sort_keys=True, indent=2) + "\n"


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        text = render(openapi_dict(Path(tmp)))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text)


if __name__ == "__main__":
    main()
