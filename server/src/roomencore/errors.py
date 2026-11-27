"""Errors shared by backends and the API."""


class RoomEncoreError(Exception):
    """Base error."""


class NotFound(RoomEncoreError):
    """Unknown speaker or group."""


class InvalidRequest(RoomEncoreError):
    """Request is well-formed but not valid for the current state (e.g. out-of-range position)."""


class SpeakerError(RoomEncoreError):
    """A speaker failed or could not be reached."""


class NeedsLink(RoomEncoreError):
    """A music service needs to be (re)linked before it can be used."""


class ProviderBusy(RoomEncoreError):
    """A music service is rate-limiting us; try again later."""


class ProviderNotConnected(RoomEncoreError):
    """The music provider is not connected in this household."""


class ProviderAuthExpired(RoomEncoreError):
    """The music provider's sign-in has expired and needs reconnecting."""


class NotSupported(RoomEncoreError):
    """The provider does not support this operation."""


class NotEditable(RoomEncoreError):
    """The playlist cannot be edited by us."""


class PlaylistChanged(RoomEncoreError):
    """The playlist changed since it was read; reload and retry."""


class ServiceError(RoomEncoreError):
    """The music service returned an error."""


class Unavailable(RoomEncoreError):
    """The feature needs something this server is not running (e.g. speakers)."""


class LimitReached(RoomEncoreError):
    """A party guest hit their waiting or total request limit."""

    def __init__(self, kind: str, limit: int) -> None:
        self.code = f"limit_{kind}"
        what = "waiting at once" if kind == "waiting" else "in total"
        super().__init__(f"You can have {limit} songs {what}")


class Blocked(RoomEncoreError):
    """The party host blocked this guest."""


class RateLimited(RoomEncoreError):
    """Too many requests from this client."""


class Conflict(RoomEncoreError):
    """The request conflicts with the current state."""


ERROR_CODES: dict[type[RoomEncoreError], tuple[int, str]] = {
    ProviderBusy: (503, "busy"),
    NotFound: (404, "not_found"),
    InvalidRequest: (400, "invalid_request"),
    SpeakerError: (502, "speaker_error"),
    NeedsLink: (409, "needs_link"),
    ProviderNotConnected: (409, "provider_not_connected"),
    ProviderAuthExpired: (409, "provider_auth_expired"),
    NotSupported: (400, "not_supported"),
    NotEditable: (403, "not_editable"),
    PlaylistChanged: (409, "playlist_changed"),
    ServiceError: (502, "service_error"),
    Unavailable: (503, "unavailable"),
    LimitReached: (422, "limit_waiting"),
    Blocked: (403, "blocked"),
    RateLimited: (429, "rate_limited"),
    Conflict: (409, "conflict"),
}


def error_code(exc: Exception) -> tuple[int, str]:
    """HTTP status and API error code for an exception."""
    for cls, code in ERROR_CODES.items():
        if isinstance(exc, cls):
            return code[0], getattr(exc, "code", code[1])
    return 500, "internal_error"
