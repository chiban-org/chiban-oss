# State packs

- One folder per state: `nh`, `me`, `ky`. Each `index.ts` exports a `StatePack` (schema in `src/features/packs/schema.ts`), and `src/features/packs/registry.ts` lists them. `CHIBAN_PACK` picks the pack at run time; the default is `nh`.
- Import pack code through the `@packs/<id>/...` alias.
- A pack's tests run in the root Vitest lanes. A test file lands in the integration lane when it imports the test database helpers (`vitest.classify.ts`), whatever its name. Run one pack: `pnpm exec vitest run --project unit packs/me` or `--project integration packs/me --maxWorkers=2`.
- Engine code never imports `@packs/<id>` or names a pack's keys; `src/features/packs/packCoupling.test.ts` enforces it. The registry, `src/test/`, `src/features/demo/` and `src/features/packs/probes/` are the exceptions. `src/test/packs/xx` is the fictional pack that engine tests use.
- The state pages under `docs-site/docs/state-packs/*/_generated/` are rendered from the pack manifests. After changing a manifest, starters, clocks or holidays, run `pnpm docs:generate` from the repo root; `scripts/docsSite/generatedPages.test.ts` fails when a page is stale.
- Maine and Kentucky end-to-end specs live in `e2e/me` and `e2e/ky` and run only through `pnpm test:e2e:me` and `pnpm test:e2e:ky`.
