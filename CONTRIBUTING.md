# Contributing

Thanks for helping. RoomEncore is a local Sonos controller with a web app and a Home Assistant integration; [CLAUDE.md](CLAUDE.md) and [docs/README.md](docs/README.md) explain how it fits together.

- Open an issue first for anything bigger than a small fix.
- Work on a branch and open a pull request against `main`. Keep changes small and single-purpose.
- Tests first. Server: `cd server && uv run pytest -q && uv run ruff check`. Web: `npm test` and `npm run typecheck`. Tests use `FakeBackend`, never real speakers.
- Update the matching page in `docs/` in the same pull request (API changes go in `docs/api.md`).
- Keep personal details out of code, docs, tests and commit messages: no real room or speaker names, device ids, addresses, email or dashboard names. Use generic examples such as `Living Room` and `192.168.1.x`.
- Speakers play from the music service; RoomEncore never streams audio.
