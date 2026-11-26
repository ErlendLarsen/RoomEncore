# 8a.2c Format badges: design

Date: 2026-11-26. Branch `feat/8a.2c-format-badges`, on top of 8a.2b (house music). The owner was away; the binding
rulings are in `docs/superpowers/away-decisions-2026-11-26.md` under "8a.2c format badges: rulings", and the calls I
made while building it are appended there.

## Intent

Show what the speaker says about the audio it is playing, as small text chips under the track title: "Dolby Atmos"
for a film on the TV input, "Lossless" or "Hi-Res" for a FLAC track. Only what the speaker reports; never a guess.

## Goals and non-goals

Goals:

- One `audio_format` object on each group in the household state, `null` when nothing is known.
- A pure, table-tested detection module; SoCo and `FakeBackend` both fill the field.
- The same badges as an HA `media_player` attribute.
- Chips in now playing (app, card sheet) and on the house stage.

Non-goals:

- Asking music services for quality (Spotify, Apple Music APIs). Services that hide it get no badge.
- Brand logos or assets. Plain text only.
- A setting to hide the chips.
- Reading the TV format outside the normal state refresh.

## API shape

`Group.audio_format`, on the group because now playing is per group (the coordinator plays; a home theatre on TV is
its group's coordinator):

```json
{"badges": ["Hi-Res"], "source": "track", "codec": "flac", "bit_depth": 24, "sample_rate": 96000,
 "input_format": null}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `badges` | string[] | Ordered display labels; may be empty. |
| `source` | `"tv"` or `"track"` | Where the format came from. |
| `codec` | string or null | `flac`, `alac`, `wav`, `aiff`, `mp3`, `aac`, `ogg`; `null` when unknown. |
| `bit_depth` | integer or null | From DIDL `res@bitsPerSample`. |
| `sample_rate` | integer or null | Hz, from DIDL `res@sampleFrequency`. |
| `input_format` | string or null | The raw TV input format string SoCo reports (`source: "tv"` only). |

`null` when the speaker reports nothing usable (no track, unknown codec and no depth or rate, TV read failed).

## Mapping

TV input (`soundbar_audio_input_format`), case-insensitive, first match wins:

| Input contains | Badge |
| --- | --- |
| "no input", "no audio" | none |
| "atmos" | Dolby Atmos |
| "multichannel pcm" | Multichannel PCM |
| "truehd", "dts" | none (not in the fixed set) |
| "dolby" | Dolby Digital |
| "pcm 2.0", "stereo" | Stereo PCM |
| anything else | none |

Track: codec from the `res` mime type (`audio/flac` and so on), else from the URI's file extension (query stripped).
`audio/mp4` and `.m4a`/`.mp4` are ambiguous (AAC or ALAC) and give no codec.

| Codec | Depth / rate | Badge |
| --- | --- | --- |
| flac, alac, wav, aiff | depth > 16 or rate > 48 kHz | Hi-Res |
| flac, alac, wav, aiff | otherwise, including unknown | Lossless |
| anything else | | none |

## Where it is read

- SoCo: in `_read_group`, from `get_current_track_info()` (its `metadata` DIDL and `uri`). When the URI is the TV
  input (`x-sonos-htastream:`), one extra read of the coordinator's `soundbar_audio_input_format`. That happens on
  every event-driven refresh and on the 60 s sound pass, never in its own loop. A failed read gives `null`.
- Fake: derived from the current track's URI, or set with `set_audio_format(group_id, fmt)` for tests and demos.

## Where it is shown

- `re-now-playing` (app, now-playing card sheet, panel): a chip row under the title.
- `re-house-home` stage: the same chips under the title.
- Mini player and room lists: no chips (too small).
- HA: `media_player` attribute `audio_format` = the badges list, or `null`.
