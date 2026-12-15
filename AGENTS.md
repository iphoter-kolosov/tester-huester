# AGENTS.md — read me first

Note for any AI agent (or human) picking up work in this repo. Skim this before proposing a plan.

## What this project is

`tester-huester` — a self-hosted, MCP-native visual QA tool: a browser extension captures a screenshot +
annotation + note on **any** site, a backend collects reports into a DB with a dashboard, and an MCP
server lets AI agents pull and triage those reports. Think "self-hosted Marker.io / BugHerd, MCP-native."
Extracted from the QA/feedback system built inside eRENTAL.

- **Design:** `docs/SPEC-mvp-vertical-slice.md`
- **How it stands vs. the market (read before pitching a "differentiator"):**
  `docs/COMPETITIVE-LANDSCAPE.md`, then the newer `docs/FEEDBACK-TOOLS-FIELD-2026-10.md`
- **How to run it:** `README.md`
- **Releasing the extension:** bump `apps/extension/package.json` version, run
  `scripts/release-extension.sh "что нового" …`, commit, deploy the board — installed extensions see
  «⬆ Новая версия» via `GET /api/extension`.
  An unpacked install whose folder gets the new files reloads itself within ~2 min (`lib/selfupdate.ts`,
  needs developer mode on in that browser profile — it is, wherever «Load unpacked» was used).

## Orient before you build — three things worth internalizing

1. **"Self-hosted + MCP-native" is NOT a moat.** Competitors already ship it — Faster Fixes is
   open-source + self-hostable + MCP; BugPin is self-host + SQLite + Docker; Marker.io and BugHerd both
   have MCP servers. Treat it as table stakes. See `docs/COMPETITIVE-LANDSCAPE.md`.
2. **The context we hand the agent is the product.** We send console, network, user steps, video frames
   and — since 0.2.0 — **the page element under every mark** (`context.marks`, `core/capture/marks.ts`),
   with no extra "pick element" click. Keep extending this axis.
3. **The overlay lives on someone else's page.** Keys typed into it must never reach the host site
   (`lib/keys.ts`, `isolateKeys`) — a map site once swallowed every Space of a report.
4. **The tester does not classify.** Since 0.2.2 the overlay and editor have no type/severity/project/assignee
   pickers: every report goes as a `med` bug to the ingest key's board, unaddressed, and the hub's Хуестер routes
   it. Hotkey layouts live in `lib/layout.ts` (default `gamer`, stored extension-wide); every key caption is
   derived from it — never hardcode a key letter in markup.

5. **Paired browsers (0.3.0).** A person's browser (tester, worker) is paired on the dashboard `/browsers` with an
   single-use 8-character code valid for 24 hours. The extension then sends `browserToken`, and the board files the note under that person and only
   into the projects the owner ticked (first = default board). A move (`toProjectKey`) out of that set is refused
   (`browser_scope`), and the hub's Хуестер routes only among them (`allowedBoards`, agent-hub `qa/huyester.ts`).
   Public install guide for Windows Chrome/Brave: `/extension` (RU/EN/HU); permanent zip: `/extension/latest.zip`.
   Guide screenshots: `apps/web/public/extension/guide/<lang>/`, retaken by a Playwright run with the unpacked zip.

6. **Embed.** The owner registers exact origins and project ids in `/sites`. The host server signs one-use
   passes with `@th/embed/server`. See `packages/embed/README.md`. Only create/rotate may reveal a site secret.
   Both ingest routes share `apps/web/lib/ingestCore.ts`. Ordinary keys are project-bound. Embed keeps the
   signed scope for subsequent hub moves and reports `trust` and `via: 'embed'` to REST and MCP.
   The web dev/build scripts generate `public/embed.js` and the optional `public/embed-early.js` from
   `packages/embed/src/widget`. Before a pass, only errors and warnings may be buffered in page memory.

7. **Owner proof (0.3.1).** `creator: owner` on ingest requires a hashed owner credential issued after login
   (`/extension/owner`) or a valid hub delegation. Ordinary keys give `guest:<project>` or the declared agent,
   paired browsers give `browser:<id>`. REST and MCP expose `reporterTrust`, `trust` and `via`.
   Always check every identity input with `lib/ownerProof.ts` before agent writes. Prefer `x-project-key` for reads.

## Repo facts (so you don't get surprised)

- **Monorepo:** pnpm + Turborepo. `packages/core` (annotator, framework-agnostic), `packages/db`,
  `apps/web` (Next.js API + dashboard), `apps/mcp` (stdio MCP), `apps/extension` (WXT, MV3).
- **DB is raw `node:sqlite`** in `packages/db/src/db.ts` (zero deps). Despite the SPEC mentioning
  Drizzle/Postgres, **Drizzle is not used** — `packages/db/src/schema.ts` and `client.ts` are empty
  stubs. Columns map 1:1 to an eventual Postgres schema.
- Dashboard sign-in is controlled by `DASH_PASSWORD`. Owner passes always require a signed login.
- The collector limits JSON to 64 MiB (Embed 12 MiB) and checks compressed replays before storing attachments.
  Authenticated raw image/video uploads are limited to 12/40 MiB. Runtime files are served via `/api/asset`.

## Working agreement

- Develop on a feature branch, keep docs (`README.md`, this file, `docs/`) in sync with code changes.
- Match the existing code's style, comment density, and idioms — the codebase explains *why*, not *what*.
- If you resolve a "known gap" above, update this file so the next agent isn't misled.
