"""Errors shared by backends and the API."""


class RoomEncoreError(Exception):
    """Base error."""


class NotFound(RoomEncoreError):
    """Unknown room or group."""


class InvalidRequest(RoomEncoreError):
    """Request is well-formed but not valid for the current state (e.g. out-of-range position)."""


class SpeakerError(RoomEncoreError):
    """A speaker failed or could not be reached."""


class NeedsLink(RoomEncoreError):
    """A music service needs to be (re)linked before it can be used."""


class ProviderBusy(RoomEncoreError):
    """A music service is rate-limiting us; try again later."""


ERROR_CODES: dict[type[RoomEncoreError], tuple[int, str]] = {
    ProviderBusy: (503, "busy"),
    NotFound: (404, "not_found"),
    InvalidRequest: (400, "invalid_request"),
    SpeakerError: (502, "speaker_error"),
    NeedsLink: (409, "needs_link"),
}


def error_code(exc: Exception) -> tuple[int, str]:
    """HTTP status and API error code for an exception."""
    for cls, code in ERROR_CODES.items():
        if isinstance(exc, cls):
            return code
    return 500, "internal_error"
