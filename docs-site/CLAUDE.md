# Documentation site

- Docusaurus, with its own `package.json` and lockfile. Run commands from `docs-site/`: `pnpm start` (port 3300), `pnpm build`, `pnpm typecheck`, `pnpm test`.
- Pages are written for town staff and residents doing a task, not as a walk through the code.
- Never edit a file under `docs/**/_generated/`. `pnpm docs:generate`, run from the repo root, writes them from the state packs, and `scripts/docsSite/generatedPages.test.ts` at the root fails when one differs.
- Screenshots: `shots/*.json` lists each shot, `pnpm shots` captures them into `static/img/shots/` from `SHOTS_BASE_URL` (the public demo by default). Add a shot to a manifest instead of committing a hand-made image.
- `pnpm deploy` publishes the live site. Run it only when asked.
