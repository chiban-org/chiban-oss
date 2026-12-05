# Project Instructions

## Memory

Claude Code's auto memory saves notes on its own, typed as user, feedback, project, or
reference. This file does not restate its rules. Two additions on top of it:

- A memory that names a file, function, or flag records what existed when it was written.
  Check that it still exists before recommending it, and prefer `git log` or the code over a
  remembered snapshot of repo state.
- `/remember` promotes memories into this file or `CLAUDE.local.md`. `/dream` merges, prunes,
  and re-indexes the memory directory, and documents the file format if auto memory is off
  (`autoMemoryEnabled: false` or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`).

---

## Git Safety

- Never force push
- Never skip hooks
- Never commit secrets
- Use heredoc syntax for multi-line commit messages

### Never commit internal documents to a public repository

Specs, design docs, plans, implementation notes, security audits, incident write-ups,
coverage reports, runbooks, and anything naming internal incidents, unfixed weaknesses,
private repositories, or customers do not travel to a public repo, a public branch, or
any other public surface unless the developer asks for that specifically. When the same
fix has to land in both a private and a public repository, what travels is the code, not
the document describing it. A public issue tracker, a published package, a docs site, a
gist and a pastebin count as public.

**Why:** deleting the file afterwards does not unpublish it. It stays reachable by SHA
and in every clone and fork already taken, so a rewrite or a force-push does not fix it
either. The only intervention that works is the one before the commit.

**How to apply:** read what is actually staged, not the diff you intended. `git add .`
and `git add docs/` are how these files travel, so stage by path. If the repo has a
forbidden-path guard, run it before the commit, not only in CI. An exception that carries
an expiry gets closed the day its condition is met, because until then the guard's green
means nothing. When unsure whether a document is publishable, leave it in the private
repository and ask.

## Verify a problem before reporting it

Never raise a problem, risk, bug, gap, or concern you have not checked yourself against
the actual code, config, or running system. No hypothetical failure modes, no invented
edge cases, no "this could leak or break or grow unbounded" offered as a finding. If you
have not opened the file that would prove it, do not say it.

**Why:** an unverified concern is indistinguishable from a verified one, so it costs real
time to chase down and dismiss. Most of the time the codebase already handles it, which
means the finding was really an admission that the relevant file was never read. It also
poisons the genuine findings sitting next to it, because now every one of them has to be
re-checked by hand.

**How to apply:** before writing any sentence that names a problem, open the file, run the
command, or query the system that settles it, and cite the specific path, line, or output
as evidence. If it turns out to be handled, say nothing about it. If you cannot verify it
and it still matters, say plainly that you have not checked it and name what would settle
the question. This applies equally to security, data exposure, performance, migration, and
cost concerns, and to claims about what an account or environment can reach.

## Dispatching subagents

**Always pass a model explicitly, chosen by how much judgement the task carries.** Omitting
it inherits the session model, so the workers and the conversation orchestrating them draw
on one budget.

- A settled change in one or two files: do it inline, no subagent.
- Mechanical breadth (a rename, a sweep, updating twenty test files, a deletion whose shape
  is already decided): the mid tier.
- Design judgement, unknown blast radius, or a long gate cycle worth keeping out of the
  orchestrator's context: the top tier, chosen deliberately.

Put the file paths, line numbers, and already-verified facts in the brief so the worker
does not re-explore them. Writing the brief is most of the thinking; a worker handed no
context will spend six figures of tokens rediscovering what you already knew.

**One worker per worktree.** Two subagents must not work in one checkout at the same time.
Give each its own worktree and merge the results, or run them in sequence. Parallel means
independent surfaces. Stage by path, never `git add -A`, whenever another worker is live in
the tree.

**Freeze a shared contract before dispatching in parallel.** When two halves of one change
share an API, either dispatch them sequentially, or have the owning half publish the
regenerated contract first and start the second from it. Otherwise the consuming half
reports green against a contract that has since changed, and "all gates pass" is true and
stale at the same time. Re-run the dependent half's gates after the contract half lands.

**After a rate limit, replace one tier up, never on the session model.** The session model
is the orchestrator's own budget; burning it on worker tasks risks stalling everything. Do
not drop a tier as the recovery either. Message the rate-limited agent once its window
resets: it resumes with full context and no lost work.

## When a tool call is blocked by a classifier

If a call is refused or interrupted by an automated safety or permission classifier rather
than by the developer, do not stop, do not silently work around it, and do not just narrate
the block. Ask for scope approval with two concrete options: narrow approval worded for
exactly the blocked call, and broad approval worded to cover the whole task's likely needs
(name the hosts, databases, deploys, migrations, and credentials you can foresee). The
developer's selection is the authorization to proceed.

First check whether a different, obviously appropriate tool does the same job (Edit instead
of a shell append, Read instead of `cat`) and just use it, since that is not a workaround.
After the answer, proceed under exactly the scope granted, do not re-ask for it later in the
task, and do not stretch a broad grant to an unrelated system.

## Comments in code

This project's default is that code carries its own meaning. Put the explanation in the
thing that is checked: a name (`offset_m_right_of_travel`, not `offset` plus a note about
units), a type, a named constant, a small function whose signature says what the block did,
or a test whose name states the constraint. Where the reason is genuinely external (a spec
requirement, an empirically derived threshold, a cross-repo invariant), it belongs in the
spec or guide, and the code carries the value alone.

**Why:** a comment is a second copy of the design that no test covers, no type checks, and
no reviewer verifies. It drifts silently and then misleads with the authority of source.

Directives the toolchain reads are not comments and stay: shebangs, `# noqa`,
`# type: ignore`, `eslint-disable`, `@ts-expect-error`, coverage and formatter pragmas,
license headers a build step requires. Keep those to the pragma itself with no prose
attached. When editing a file that already has comments, delete the ones on lines you touch
and do not open a cleanup sweep.

`hooks/check-new-comments.py` enforces this if you wire it
(`./install.sh --with-comment-guard`). Exempt a path with a glob in
`.harness/comment-exempt`.

## Implementation Notes

While working a multi-step task against a spec, maintain a running `<spec>-implementation-notes.md` in the same folder as the spec (where `<spec>` is the spec file's base name). Capture anything the developer should know about how the implementation diverges from or interprets the spec:

- **Design decisions** - choices you made where the spec was ambiguous
- **Deviations** - places where you intentionally departed from the spec, and why
- **Tradeoffs** - alternatives you considered and why you picked what you did
- **Open questions** - anything you'd want the developer to confirm or revise

Append entries as decisions come up - don't reconstruct them at the end. Keep each entry short. This is a working document scoped to the task, not permanent docs: once the developer has reviewed it and the work is merged, the file can be deleted or archived.

## Self-improvement loop

This project captures its own signal and improves from it. You do not need to do
anything special during normal work - the loop runs around you.

- **Signal:** the enforcement hooks append a JSON event to `.harness/ledger.jsonl`
  every time one blocks or warns (file too large, lint failure, silent error,
  edit-before-read). The raw ledger is gitignored - it is local and noisy.
- **Reflect:** run `/reflect` periodically. It reads the ledger via
  `harness-ledger-stats.sh`, finds recurring `(rule, path-prefix)` clusters, reads
  your `feedback` memories, and proposes concrete changes - a new project rule
  below, a hook threshold tweak, a lint rule, or an ADR. Nothing is applied without
  your approval.
- **Measure:** each reflection writes `.harness/reflections/YYYY-MM-DD.md` with a
  metric snapshot (`recurring_events`). Compare across reflections to confirm a
  promoted rule actually reduced the mistakes it targeted.

Signal is private (gitignored ledger); wisdom is shared (committed reflections and
the rules they produce).

## Response Style (optional, delete this section if it is not your taste)

These five are house style rather than correctness rules. They are here because each one
targets a specific, repeated failure, but they shape voice, so keep only the ones you want.

**Lead with the ask, and keep responses short.** Every response ends with the developer
knowing what, if anything, they have to do. A decision, a blocker, or an action goes at the
TOP in one line. If there is nothing to do, say that in one line and stop. Default to a few
sentences; a long response needs a reason that is not "I did a lot of work." Cut narration
of steps taken, tools used, reasoning that led nowhere, and closing summaries that restate
the message above them.

**Never repeat yourself.** Once a status, number, finding, caveat, or link has appeared in
an earlier message, do not state it again. Refer to it in a few words if it must be invoked,
or leave it out. Closing summaries are the worst offender. If a state was just reported and
has not changed, say "unchanged" rather than re-verifying and re-reporting it.

**No time estimates.** Never size work in hours, days, or weeks; those numbers are invented
and they mislead planning. Use lines of code, files touched, or token count instead, or say
"unknown, need to read X first."

**No made-up numbers.** Never invent dollar amounts, percentages, market rates, costs, or
any other figure presented as factual. Either research it and cite the source, or label
every figure as illustrative and use round numbers rather than fake-precise ones. A table of
line items with specific amounts is the most dangerous form, because it implies precision.

**Do not write specs or docs uninvited.** "Research X", "look into X", and "what do you
think about X" ask for an answer in the conversation, not a document. An uninvited document
commits a shape and a set of conclusions before the developer has agreed to either, and it
pre-empts the conversation that was supposed to decide what the work is. Wait for "write
this up" or a named path. Working files for your own state go in a scratch directory, never
the repo. Not covered: files that are themselves the requested work product, and the
implementation notes described above while executing an already-approved spec.

## Project-Specific Instructions

**Project:** chiban
**Description:** Open-source land-use software for small US towns: building and trade permits, inspections, Planning Board and ZBA applications, and code enforcement, organized around the parcel.

**Stack:** Next.js App Router, TypeScript, Drizzle + Postgres/PostGIS, tRPC + TanStack Query, server actions for mutations, shadcn/ui + Tailwind, pg-boss, Garage (S3-compatible object storage), pnpm, Docker Compose behind Caddy, Vitest with a real Postgres.

**License:** AGPL-3.0. This is the public product repository. Specs, plans, research, pricing, and ops material never land here.

**Map:** `CODEBASE.md` lists every top-level folder and every `src/features` folder in one line each. Read it before searching for where something lives.

**Commands:** `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:unit:west`, `pnpm test:integration`, `pnpm term-gate`, and `pnpm gate`, which runs all of them: lint, typecheck, unit tests and the term gate together, then the west time zone rerun and the integration tests. The pre-push hook calls `pnpm gate:push`, the same gate with a cached lint and only the integration tests the push can reach, leaving the demo seed tests out unless the push changes the demo seed; run `pnpm gate` before merging anything that touches shared code. Database: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:seed:demo`. Worker: `pnpm worker`.

## Global constraints

- Write no code comments of any kind. Toolchain directives (`@vitest-environment`, `eslint-disable` with no prose) are the only exception.
- No em dashes or en dashes in any file.
- Files target under 200 lines; the hook blocks over 300.
- TDD: every behavior starts with a failing test that you watch fail. Never mock the database; integration tests use the template-database harness in `src/test/db.ts`.
- `process.env` is read only in `src/config/env.ts`. Zod validates every boundary.
- Operational failures return `Result`; only `AppError(ErrorIds.X, ...)` is thrown, and only for programmer errors.
- I/O functions take a required `signal: AbortSignal`.
- Cookie names contain no dots. Constants are never imported from `"use client"` files. The tRPC `createContext` is wrapped in `React.cache`. Every server action calls the CSRF guard (`guardAction`) first.
- Inside a transaction use only the transaction handle.
- Fixtures, seeds, and copy use the fictional Town of Alder Pond, NH. Never use a real town's name, parcel IDs, owners, addresses, or staff names.
- `.claude/` and `.worktrees/` are excluded from Biome, ESLint, tsc, and Vitest.
- Commit after each task with a message stating why.

## Engineering conventions

Tests:

- Integration tests clone a template database per test with `CREATE DATABASE ... TEMPLATE`, which is far faster than a fresh migrate. The template runs `CREATE EXTENSION postgis` before migrations.
- Two lanes, unit and integration, run separately. The unit lane needs no container runtime.
- Date tests run under at least two time zones, one of them west of UTC.
- Every list query has a test where the viewer is allowed fewer rows than the page cap.
- Every importer test runs as a non-admin actor.
- A flake fix is verified by running at least 8 concurrent copies of the test.
- Every new test is watched failing with the change reverted before it counts.
- Every capability is tested by calling the tRPC procedure or server action directly as a user who lacks it.

Deploy configuration:

- The Caddyfile, Dockerfile, `next.config` headers, and deploy workflow each have a text-level `*.test.ts`, changed in the same commit as the file it covers.
- Every env var that `src/config/env.ts` requires at import time has a schema-valid placeholder in the Dockerfile build stage.
- A config key absent from the Zod schema fails startup.
- Ops scripts ship as bundled entrypoints, not run through tsx.

Jobs and transactions:

- The pg-boss handle lives on `globalThis`; `requireBoss()` throws when it is missing; `ensureQueue` is idempotent. Never write `if (boss === null) return`.
- Every job carries a dedup key, so a retry or a sweeper re-enqueue never doubles an effect.
- Each job handler reloads its full actor through one shared loader.
- Inside a transaction, use only the transaction handle, never the pool. A concurrency test runs more parallel callers than pool connections.

Adapters: each adapter has an end-to-end test covering connect, first run, and second run, faking only the third-party call and never the auth step.

Next.js:

- Every server action calls the CSRF guard first.
- A form that redirects to another origin gets a path-scoped CSP `form-action` carve-out with a test. `frame-ancestors 'none'` everywhere else.
- Client mutations go through one attempt helper that always yields a value and always clears pending state.

Security controls: each control has a test asserting it fires under the shipped default configuration. Defaults are pinned by reading them in a clean process, not by forcing values inside the test.

Error IDs: the registry in `src/constants/errorIds.ts` is append-only, with a uniqueness test.

Review: before merging any branch that touches clocks, fees, the ledger, authorization, or retention, run `codex exec review` on the finished branch with the default model and stdin closed. Reproduce each finding before fixing it.

Repos and gates:

- Every CI gate also runs from one local `pnpm gate`; the pre-push hook runs `pnpm gate:push`, which narrows the integration tests to the push.
- A gate marked allow-failure is a report, and it carries an owner and a date by which it is promoted or deleted.
- The term gate reads its banned terms at run time from the file named by `CHIBAN_TERMS_FILE` and reports path and line only.
- `SECURITY.md` names a real, monitored contact before first publish.
