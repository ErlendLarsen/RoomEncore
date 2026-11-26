# 8a.3a Device layouts: plan

Spec: `docs/superpowers/specs/2026-11-26-8a3a-device-layouts-design.md`. TDD, one commit per task. Web only.

1. **Rule and watcher.** In `web/src/device-layout.ts`, add `deviceLayout(w, h)` and `watchLayout(host, set)`, using
   a ResizeObserver plus window resize that returns a stop function. Write table tests in
   `web/test/device-layout.test.ts`.
2. **Shell wiring.** `re-app` reflects `layout` and starts and stops the watcher. Split and wide (when not in House
   mode) render the two panes: Home on the left, and the tab or the inline queue on the right. They hide the mini
   player. The header is measured in every mode (`--head-h`). Write tests in `web/test/device-layouts.test.ts`.
3. **Layout CSS.** In `web/src/layout-styles.ts`, write the compact, split and wide rules (side navigation, cap,
   gutters, push offset) and the House compact rail, all added to `re-app`'s styles. Write a test that checks the
   rules are present.
4. **Docs.**
   - A new `docs/guides/web-app.md` with a Layouts section, linked from `docs/README.md` and `dashboard-cards.md`.
   - Decisions 128 and up.
   - Tick the roadmap item.
   - Rulings and manual tests in the away log.
5. **Verify and push.** Run the full web suite, tsc and the build. Look at it in a browser at 466×678, 669×951,
   390×844, 1280×800 and 1440×900. Then push.
