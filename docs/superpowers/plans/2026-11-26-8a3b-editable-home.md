# 8a.3b Editable Home: plan

Spec: `docs/superpowers/specs/2026-11-26-8a3b-editable-home-design.md`. TDD, one commit per task.

1. **Sections and rendering.** `music/home_layout.py`: `Section`, kinds, `offers`, `options`, `default_layout`,
   `validate`. `Shelf.section`, tagged in the Apple, Spotify and history shelves. `build_home(registry, sections,
   local)` renders in layout order (one `home()` per provider, library sections time-boxed). Tests in
   `tests/test_home_layout.py`.
2. **Setting and API.** `SettingsStore.home_layout()` / `set_home_layout()`; `api/home_settings.py` with GET, PUT and
   DELETE `/settings/home`; `/music/home` honours the layout and returns `section`. Tests in
   `tests/test_rest_home_layout.py`. Regenerate the OpenAPI spec.
3. **Client and editor.** `HomeLayout` types and `homeLayout`/`setHomeLayout`/`resetHomeLayout` in
   `@roomencore/client`; `web/src/views/home-editor.ts` in Settings; the app reloads shelves on `settings_changed`.
   Tests in `web/test/home-editor.test.ts`.
4. **Docs.** `docs/api.md`, the web-app guide, decisions 133 and up, roadmap tick, rulings and manual tests.
5. **Verify and push.** Server tests and ruff; web vitest, tsc and build; push.
