# 8.5b Presence blueprint — plan

Spec: `docs/superpowers/specs/2026-11-25-85b-presence-blueprint-design.md`. Two tasks.

## T1 Blueprint + integration tests (TDD)
- Write `integration-tests/tests/test_blueprint.py` first. Use the `loaded` fixture pattern from
  `test_automations.py` (fake server with WAKE automation, `/settings/away`, `/automations/{a}/run`).
  Copy the repo's `blueprints/automation/roomencore/presence_away_mode.yaml` into
  `hass.config.path("blueprints/automation/roomencore/")`, then `async_setup_component(hass,
  "automation", {"automation": {"use_blueprint": {"path": "roomencore/presence_away_mode.yaml",
  "input": {...}}}})`. Set `zone.home` with `hass.states.async_set`.
- Cases: leave after delay (use `async_fire_time_changed`) → `PUT /settings/away {"enabled": true}`
  and, when `leave_automation` is the run button, `POST /automations/a1/run`; arrive → away off and
  arrive run; no optional inputs → only away calls; nobody-home shorter than the delay → nothing.
- Then write the blueprint to make them pass. Run `uv run pytest -q` and `uv run ruff check` in
  `integration-tests/`.

## T2 Docs recipe
- `docs/integration.md`: a **Blueprints** section after the entity sections (import link, manual
  install, inputs table, the Leaving / Welcome home recipe). Link it from `README.md` if the README
  lists HA features.
