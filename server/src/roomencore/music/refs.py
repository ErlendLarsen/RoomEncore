"""Give every track in a state or queue payload a ref, so any item can go to a playlist.

A track a provider recognises gets ``ref``; any other gets ``raw_ref``
(``sonos:raw:<urlsafe-b64 uri>``), which the Sonos playlist provider accepts as-is.
"""
from __future__ import annotations

import base64
from collections.abc import Callable
from typing import Any


def raw_ref(uri: str) -> str:
    return "sonos:raw:" + base64.urlsafe_b64encode(uri.encode()).decode()


def annotate_refs(payload: Any, ref_for_uri: Callable[[str], str | None]) -> Any:
    """Add ``ref`` or ``raw_ref`` in place to every dict with a string ``uri``."""
    if isinstance(payload, list):
        for v in payload:
            annotate_refs(v, ref_for_uri)
    elif isinstance(payload, dict):
        uri = payload.get("uri")
        if isinstance(uri, str) and uri:
            ref = ref_for_uri(uri)
            if ref:
                payload["ref"] = ref
            else:
                payload["raw_ref"] = raw_ref(uri)
        for v in payload.values():
            if isinstance(v, (dict, list)):
                annotate_refs(v, ref_for_uri)
    return payload
