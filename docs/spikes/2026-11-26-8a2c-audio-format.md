# 8a.2c: audio format sources (desk notes, not yet checked on speakers)

Date: 2026-11-26 · No real-speaker run; everything here comes from the code and must be confirmed (see the away log's manual tests).

- SoCo has `SoCo.soundbar_audio_input_format` (checked with `hasattr` only). It returns the soundbar's own text. The exact strings ("Dolby Atmos", "Dolby 5.1", "PCM 2.0", "No input", …) are unverified, so `audio_format.for_tv` matches substrings and keeps the raw text as `input_format`.
- The property is meaningful only while the group plays `x-sonos-htastream:`; RoomEncore reads it only then.
- Track quality comes from the DIDL `res` element in the position info metadata: `protocolInfo` (mime type is the third field), `bitsPerSample`, `sampleFrequency`. Which services fill these in is unknown; NAS/local library files are the likely ones. Streaming services usually give a lossy or no mime type, so they show no badge.
- `audio/mp4` and `.m4a` can be AAC or ALAC, so they give no codec.
