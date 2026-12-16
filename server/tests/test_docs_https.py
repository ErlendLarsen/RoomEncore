"""docs/guides/https.md has a troubleshooting entry for each thing the HTTPS page can report."""
import re
from pathlib import Path

ROOT = Path(__file__).parents[2]
SHEET = (ROOT / "web" / "src" / "https-status.ts").read_text()
GUIDE = ROOT / "docs" / "guides" / "https.md"


def test_troubleshooting_covers_every_problem_and_warning():
    problems = re.findall(r'^  (\w+): \["([^"]+)", "[^"]+"\],', SHEET, re.MULTILINE)
    warnings = set(re.findall(r'add\("(\w+)"', SHEET)) - {"problem"}
    assert problems and warnings, "https-status.ts changed shape"
    text = GUIDE.read_text()
    missing = [code for code in warnings if f"`{code}`" not in text]
    missing += [code for code, what in problems if f"`{code}`" not in text or what not in text]
    assert not missing, f"not in docs/guides/https.md: {sorted(missing)}"
