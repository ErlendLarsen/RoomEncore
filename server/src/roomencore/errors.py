"""Errors shared by backends and the API."""


class RoomEncoreError(Exception):
    """Base error."""


class NotFound(RoomEncoreError):
    """Unknown room or group."""


class InvalidRequest(RoomEncoreError):
    """Request is well-formed but not valid for the current state (e.g. out-of-range position)."""


class SpeakerError(RoomEncoreError):
    """A speaker failed or could not be reached."""
