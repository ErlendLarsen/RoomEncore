# Speaker button card (`custom:roomencore-pill`)

Approved 2026-11-28: named pill, kept in the browser (not a Home Assistant helper, so each device picks for itself).

- Pill card: required `name`; starts from `entity`/`speaker`. Cards with `pill: <name>` follow it and hide their button.
- Shared state: `web/src/card/pill-store.ts`.
