"""Compare dotted server versions like "0.4.0" (pre-release/build suffixes are ignored)."""

from __future__ import annotations

import re


def parse(version: str) -> tuple[int, int, int]:
    numbers = [int(n) for n in re.findall(r"\d+", re.split(r"[-+]", version)[0])[:3]]
    major, minor, patch = (numbers + [0, 0, 0])[:3]
    return major, minor, patch


def is_older(version: str, minimum: str) -> bool:
    return parse(version) < parse(minimum)
