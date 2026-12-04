# End-to-end tests

- Playwright. Import `test`, `expect` and the helpers from `e2e/fixtures/test.ts`, not from `@playwright/test`.
- The spec suffix picks the run: `*.spec.ts` runs in `pnpm test:e2e`, `*.phone.spec.ts` in its phone project, and `*.demo.spec.ts`, `*.me.spec.ts`, `*.ky.spec.ts` only through `pnpm test:e2e:demo`, `:me` and `:ky`.
- `E2E_PORT` sets the server port, the database (`chiban_e2e_<port>`, plus the pack id when `CHIBAN_PACK` is set) and the storage bucket (`e2e/fixtures/settings.ts`). Two runs at once need two ports. Never use 3000, the dev server's port.
- Global setup prepares the database and `e2e/setup/startServer.ts` builds and starts a fresh server for every run; there is no server reuse.
- The run needs a real `.env`, plus the Postgres, Mailpit and Garage containers. Sign-in and notice specs read mail from Mailpit through `e2e/fixtures/mailpit.ts`.
- Run one spec while working: `pnpm exec playwright test e2e/boards/<file>.spec.ts`.
