# 8a.2c Format badges: plan

Spec: `docs/superpowers/specs/2026-11-26-8a2c-format-badges-design.md`. TDD, one commit per task.

1. **Detection module.** `server/src/roomencore/audio_format.py`: `AudioFormat` dataclass, `for_tv(raw)`,
   `for_track(uri, didl)`, `is_tv_uri(uri)`. Table-driven tests in `server/tests/test_audio_format.py`. Add
   `Group.audio_format` (default `None`).
2. **Backends and API.** SoCo `_read_group` fills it (TV read only on the TV URI, failure gives `null`); `FakeBackend`
   derives it from the track URI and has `set_audio_format`. Tests in `test_soco_backend.py`, `test_fake_backend.py`,
   `/state` via REST. `docs/api.md` group table, example and null case; regenerate OpenAPI.
3. **HA attribute.** `media_player` `audio_format` = badges or `null`; integration test; `docs/integration.md`.
4. **Web.** Client `AudioFormat` type; `formatBadges()` chip row in `bits.ts`, used in `re-now-playing` and the house
   stage; tests.
5. **Docs and wrap-up.** Guides (`dashboard-cards.md`), decisions 124+, roadmap tick, away log rulings and manual
   tests, spike note; full suites, self-review, push.
