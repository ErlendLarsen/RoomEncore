"""Home sections: which provider offers which kind, the default layout, and validation."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, get_args

from ..errors import InvalidRequest
from .model import Capability
from .providers.base import Provider
from .ref_registry import Registry

SectionKind = Literal["recent", "suggestions", "playlists", "favourites"]
SECTION_KINDS: tuple[str, ...] = get_args(SectionKind)
LOCAL = "roomencore"  # play history; not a registry provider
LOCAL_NAME = "Play history"
LOCAL_KINDS = ("recent", "suggestions")
HOME_KINDS = {"recent": Capability.RECENT, "suggestions": Capability.RECOMMENDATIONS}
LIBRARY_KINDS = {"playlists": ("playlist", "playlists"), "favourites": ("favourites",)}


@dataclass(frozen=True)
class Section:
    kind: str
    provider: str

    def to_json(self) -> dict:
        return {"kind": self.kind, "provider": self.provider}


def _capabilities(p: Provider) -> set[Capability]:
    """What the provider's sections need, which a signed-out provider may not report."""
    return getattr(p, "layout_capabilities", p.capabilities)


def library_kind(p: Provider, kind: str) -> str | None:
    """The provider's library kind behind a playlists/favourites section, else None."""
    if Capability.LIBRARY not in _capabilities(p):
        return None
    return next((k for k in LIBRARY_KINDS.get(kind, ()) if k in p.library_kinds), None)


def offers(p: Provider, kind: str) -> bool:
    if kind in HOME_KINDS:
        return HOME_KINDS[kind] in _capabilities(p)
    return library_kind(p, kind) is not None


def options(registry: Registry) -> list[dict]:
    out = [{"kind": k, "provider": LOCAL, "provider_name": LOCAL_NAME, "status": "connected"}
           for k in LOCAL_KINDS]
    for p in registry.providers():
        out += [{"kind": k, "provider": p.id, "provider_name": p.name, "status": p.status()}
                for k in SECTION_KINDS if offers(p, k)]
    return out


def default_layout(registry: Registry) -> list[Section]:
    """Today's Home: history, then each provider's recent and suggestions."""
    out = [Section("suggestions", LOCAL), Section("recent", LOCAL)]
    for p in registry.providers():
        out += [Section(k, p.id) for k in ("recent", "suggestions") if offers(p, k)]
    return out


def stored_layout(raw: list[dict] | None) -> list[Section] | None:
    """The stored setting as sections (None: use the default); malformed entries dropped."""
    if raw is None:
        return None
    return [Section(d["kind"], d["provider"]) for d in raw
            if isinstance(d, dict) and d.get("kind") in SECTION_KINDS
            and isinstance(d.get("provider"), str)]


def validate(sections: list[Section], registry: Registry) -> None:
    seen: set[Section] = set()
    for s in sections:
        if s in seen:
            raise InvalidRequest(f"section {s.kind}/{s.provider} is listed twice")
        seen.add(s)
        if s.provider == LOCAL:
            ok = s.kind in LOCAL_KINDS
        else:
            p = registry.peek(s.provider)
            ok = p is not None and offers(p, s.kind)
        if not ok:
            raise InvalidRequest(f"{s.provider} does not offer a {s.kind} section")
