# tester-huester

A browser extension that captures a QA note (screenshot + drawing + text) on **any** website, and a
backend that collects every report into a database with a **dashboard** — reachable by hand, by **API**,
and by **MCP**, so AI agents pull reports and act on them. Self-hosted, MCP-native "Marker.io / BugHerd".

Extracted and re-architected from the QA/feedback system built inside eRENTAL.

## Хуестер Embed

Владелец подключает сайт в разделе «Сайты» (`/sites`), выбирает точные Origin и проекты и один раз получает секрет. Сайт выдаёт вошедшему пользователю одноразовый пропуск через `@th/embed/server`. После этого Ctrl+Shift+Y открывает форму со снимком и пометками без установки расширения. [Инструкция для Next.js и Express](packages/embed/README.md).

Расширение, отдельное окно и Embed используют общий редактор `@th/core/feedback`. В нём можно выбрать тип замечания, разметить основной снимок и до десяти вложений, записать воспроизведение ошибки и выбрать отрезок видео. Esc сохраняет черновик, Ctrl+Enter отправляет отчёт. [Возможности и расположение кода](docs/parity.md).

Для ранних ошибок подключайте `embed.js` в `<head>` перед кодом сайта. Если виджет загружается асинхронно, поставьте первым `embed-early.js`. До выдачи пропуска ошибки остаются в памяти страницы, через минуту после отказа буфер очищается.

`POST /api/embed/ingest` принимает до 12 МиБ. Автор имеет вид `site:<siteId>/<sub>`, уровень доверия берётся из подписанного пропуска. Каждый запрос расходует отдельный пропуск.

## Кто отправил замечание

Владелец входит на доску в своём профиле Chrome или Brave, открывает `/extension/owner` и нажимает «Подключить это расширение как владельца». Расширение 0.3.1 также пробует получить пропуск при запуске и каждые 6 часов. При отказе 401/403 оно удаляет пропуск и пробует получить новый один раз. Чтобы отключить профиль, завершите в нём сеанс входа и отзовите пропуск на `/extension/owner`.

Для тестировщика выдайте код на `/browsers` или [из консоли хаба сразу в хранилище](DEPLOY.md#код-подключения-без-браузера). Он подходит для одного подключения в течение 24 часов. Для второго браузера нужен новый код. При первом запуске новой версии доска аннулирует старые многоразовые коды и меняет опубликованный демо-ключ. Действующие привязки браузеров сохраняются.

В REST и MCP `get_report` поля `creator`, `reporterTrust` и `via` показывают автора, источник доверия и канал. Поле `trust` сохранено для совместимости. Прежние записи не получают подтверждения задним числом.

| Что передано | Автор | Доверие |
| --- | --- | --- |
| Пропуск владельца в `ownerToken` или `x-th-owner-token`, либо делегирование хаба в `x-th-owner-delegate` | `owner` | `owner` |
| `browserToken` или `x-th-browser` | `browser:<id>` | `tester` |
| Только ключ сбора | `guest:<имя проекта>` или объявленное имя агента | `unknown` |
| Одноразовый пропуск Embed | `site:<siteId>/<sub>` | `staff`, `tester` или `customer` |

- `/api/extension/owner-token` требует подписанную куку входа. POST выдаёт пропуск один раз, GET показывает список без токенов и хешей, DELETE с `?id=` отзывает его. При действующем входе браузер может получить новый пропуск.
- Ключ сбора разрешает только свой проект. Чужой `proj` или `projectId` возвращает 403 `wrong_project`. Без ключа и явного проекта владелец отправляет замечания на первую созданную доску. Браузер выбирает только среди разрешённых проектов. В `GET /api/projects` видны только участники доступных проектов.
- Прямое объявление имени `owner` без доказательства возвращает 403 `owner_needs_proof`. Для чтения передавайте `x-project-key`. Старый параметр `projectKey` пока поддерживается. Для `/api/manager/digest` используйте `x-th-digest-key`. Параметр `key` действует 14 дней с первого обновления схемы и вызывает предупреждение без значения ключа.
- `/api/ingest` принимает до 64 МиБ JSON, `replayGz` до 4 МиБ в сжатом виде и до 32 МиБ после распаковки. Для `/api/upload/image` (12 МиБ) и `/api/upload/video` (40 МиБ) укажите `x-ingest-key`, `x-th-browser`, `x-th-owner-token` или `Authorization: Bearer <пропуск Embed>` с разрешённым Origin.

## Status

| Piece | State |
|---|---|
| `packages/core` — `ImageAnnotator` + **repro-capture engine** (env / console / network / actions / selectors / redaction), zero runtime deps | ✅ unit-tested |
| `packages/db` — SQLite (Node 24 built-in `node:sqlite`), zero deps, `context` + `replay_url` columns | ✅ working |
| `apps/web` — `POST /api/ingest` (+ context + replay) + dashboard with **repro-context tabs + session-replay player** + blob serve-route | ✅ working |
| `apps/mcp` — MCP server: `list_reports`, `get_report`, `set_status`, **`get_repro_steps`** | ✅ working (smoke-tested) |
| `apps/extension` — MV3 (WXT): capture any tab → annotate → send, **+ MAIN-world context collector + rrweb "last 2 min" replay** | ✅ builds + e2e-tested |

The whole loop is proven: the extension screenshots the visible tab, the tester annotates + crops, and —
this is the new part — a MAIN-world collector script snapshots the **repro context** (what the app logged,
what it fetched, and what the user did, with robust selectors, all PII-masked in the browser). The report
posts to `/api/ingest`, lands in SQLite, shows on the dashboard as **Steps / Console / Network / Env** tabs,
and an AI agent can pull a ready-to-replay reproduction over MCP (`get_repro_steps`). Only "load unpacked in
Chrome + capture on a live site" needs a human.

### The repro bundle — "one capture, two consumers"

Every capture records a bounded, self-trimming bundle (the "sensory + motor" layer in `@th/core`):

- **Env** — URL, UA-CH browser/OS, viewport + DPR, timezone, languages, connection.
- **Console** — last 200 log/warn/error lines + uncaught errors + unhandled rejections (patched in the page's
  MAIN world, so it sees the *app's* console, not the extension's).
- **Network** — last 200 fetch/XHR requests: method, url, status, timing (bodies are deliberately not read).
- **Actions** — the last 100 user steps (click / type / submit / key) each with a multi-candidate selector
  (CSS via `@medv/finder` + role / accessible-name / text / `data-testid`) — the trail a human *or an agent*
  replays.
- **Redaction is in the browser, before anything leaves the page**: password/token/card fields are masked,
  `Authorization`/`Cookie` headers and token-shaped strings are scrubbed, sensitive query params stripped.

This is the wedge: it's what paid tools (Marker.io / BugHerd / Usersnap) gate behind $149+ tiers, here free
and self-hosted — and it's MCP-native, so it doubles as the recorded "hands" of a future testing agent.

### Session replay — the "last 2 minutes"

While the extension is on it continuously records a **circular buffer of the last ~2 minutes** of the page
as an [rrweb](https://github.com/rrweb-io/rrweb) DOM stream (not a screen video — a compact, replayable DOM
timeline). On capture, that buffer rides along with the report and the dashboard replays it in a player.
`maskAllInputs` is on, so field values never enter the recording; it's opt-out from the popup. Blobs
(screenshots + replay JSON) are written to a data dir and served by `/api/asset/<name>` — which, unlike
`public/`, works for runtime-written files in production. See `docs/SPEC-session-replay.md`.

## Run it

```bash
pnpm install
pnpm --filter @th/db seed        # creates th.db + a Demo project with random keys
pnpm --filter @th/web dev        # dashboard + API at http://localhost:4319
pnpm --filter @th/mcp smoke      # drive the MCP server like an agent would
pnpm --filter @th/mcp docs       # regenerate docs/AGENT-WORKFLOW.md (--check fails if it is stale)
```

## Подключить агента — одной командой

```bash
export TH_DASH_PASSWORD='<пароль панели>'      # PowerShell: $env:TH_DASH_PASSWORD = '…'
node scripts/add-agent.mjs <доска> <handle> --dir <каталог агента>
```

Вместо «создать доску → скопировать ключ агента → скопировать ключ ingest → собрать руками `claude mcp add` →
не забыть `TH_AGENT`»: скрипт создаёт доску (если её нет), забирает **оба** ключа и пишет MCP-сервер в
`~/.claude.json` для указанного каталога — с `TH_COLLECTOR`, `TH_PROJECT_KEY`, **`TH_AGENT`** и `TH_INGEST_KEY`, —
после чего проверяет записанный ключ на живой доске. Владельцу остаётся ровно одно: **перезапустить приложение
агента** (MCP-серверы читаются один раз при старте).

Сервер в записи запускается одним процессом: `node <репозиторий>/apps/mcp/bin/remote.mjs` — без `pnpm` и `tsx`,
которые на каждый ход агента поднимали пять лишних процессов и ~80 МБ. Сборку `apps/mcp/dist/` запускалка обновляет
сама, когда меняются исходники. Уже подключённых агентов на нынешнюю команду переводит
`node scripts/relink-agents.mjs` (`--dir <каталог>` — один агент, `--dry-run` — только показать): меняются лишь
`command` и `args`, ключи и имя агента остаются.

Забытый `TH_AGENT` — это записи, подписанные именем ДОСКИ, и агент, которому нельзя адресовать работу; так на
боевой доске и появились имена вне состава. Без handle скрипт до записи не доходит.

- пароль — **только** через `TH_DASH_PASSWORD` (или `DASH_PASSWORD`); аргументом не принимается, чтобы не
  оставаться в истории оболочки и в списке процессов;
- ключи целиком не печатаются — только префикс и длина;
- `~/.claude.json` копируется перед записью и перечитывается после; не разобрался как JSON — копия возвращается
  на место, и об этом сказано вслух;
- уже настроенный сервер молча не затирается: видно, что есть и что стало бы, дальше нужен `--force`;
- доска по умолчанию `https://qa.ihor.work`, иначе `--collector` или `TH_COLLECTOR`; `--help` печатает все ключи.

Проверка самого установщика — на одноразовой доске, одноразовом «доме» и одноразовом `~/.claude.json`
(конфиг владельца и боевая доска не участвуют):

```bash
pnpm --filter web build && node scripts/add-agent-e2e.mjs
```

Скрипт ходит на доску теми же дверями, что и человек: `POST /api/session` — тот же пароль и та же подписанная
кука, что у формы входа, а `POST /api/projects` (только по этой куке) отдаёт ключи созданной доски.

Agents are not told how this board works by a block somebody pastes into a `CLAUDE.md`. Both MCP servers send the
rules as the protocol's `instructions` on connect, the collector serves the same text from
`GET /api/onboarding` with `x-project-key`, and `docs/AGENT-WORKFLOW.md` is generated from it — one author,
`packages/db/src/onboarding.ts`, built from the constants that enforce the rules.

Build + load the extension:

```bash
pnpm --filter @th/extension build   # → apps/extension/.output/chrome-mv3
```

Then in Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
select `apps/extension/.output/chrome-mv3`. On any site press **Ctrl+Shift+Y** (or click the extension →
📸 Capture). Draw / crop / note → **Send**. It appears on the dashboard and over MCP.
Connect a browser or owner profile as described above. No key ships in the extension.

Send a test report by hand:

```bash
curl -X POST http://localhost:4319/api/ingest -H 'content-type: application/json' \
  -H "x-ingest-key: $TH_INGEST_KEY" -d '{"note":"hello","pageUrl":"https://example.com"}'
```

## Stack

pnpm + Turborepo · TypeScript · Next.js (App Router) for API + dashboard · `node:sqlite` for dev
(swap to Postgres for prod) · MCP over stdio · WXT for the MV3 extension · `@medv/finder` for selectors.

See `docs/SPEC-mvp-vertical-slice.md` for the design, and
`docs/COMPETITIVE-LANDSCAPE.md` for how this sits vs. existing tools (Faster Fixes, BugPin, Marker.io,
BugHerd) and what that implies for the roadmap.
