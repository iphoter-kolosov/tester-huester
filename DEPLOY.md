# Deploy — tester-huester

Production target: Oracle VPS **hermes** (`84.235.175.42`, ARM64, 24 GB) — already has Docker, PM2 and a
running Cloudflare tunnel named **erental** (`~/.cloudflared/config.yml`). We add the web dashboard/collector
as a Docker Compose service on `127.0.0.1:4319` and expose it publicly as **qa.ihor.work** through that same
tunnel (the `*.ihor.work` Universal SSL cert already covers it).

Architecture recap:

- **web** (`@th/web`, this image) — Next.js. Serves the collector API (`/api/ingest`, `/api/asset/*`) and the
  triage dashboard. The only thing that runs in Docker.
- **DB** — Node 24 built-in `node:sqlite`, a single file on a persistent volume. No Postgres.
- **MCP** (`@th/mcp`) — stdio server, **not** in Docker. It runs beside the agent/chat that consumes the
  reports and reads the same SQLite file. See step D.
- **extension** — a Chrome extension built locally and loaded unpacked. See step C.

Requirements on the image: **Node 24** (for `node:sqlite`). The Dockerfile pins `node:24-slim` and
`pnpm@10.33.0`.

---

## A. Build & run the web service on hermes (Docker Compose)

Follow the erental deploy rules: **one deploy at a time**, keep the SSH session alive, don't hammer SSH with a
loop, and move the code with a single `tar`-over-ssh rather than `git` on the box.

1. **Ship the repo to hermes** (from your workstation, repo root). `.dockerignore` already keeps `node_modules`,
   `.next`, `.data`, `th.db*` and `.git` out — but `tar` reads the working tree, so exclude the heavy dirs
   explicitly to keep the tarball small:

   ```bash
   tar --exclude=node_modules --exclude=.next --exclude=.turbo --exclude=.wxt \
       --exclude=.data --exclude='th.db*' --exclude=.git \
       -czf - . | ssh ubuntu@84.235.175.42 'mkdir -p ~/tester-huester && tar -xzf - -C ~/tester-huester'
   ```

2. **Set the dashboard password** (compose refuses to start without it). On hermes:

   ```bash
   cd ~/tester-huester
   printf 'DASH_PASSWORD=%s\n' 'pick-a-strong-value' > .env   # not committed; compose reads it
   ```

3. **Build and start** (single run, then detach — don't loop):

   ```bash
   docker compose up -d --build
   docker compose logs -f web   # watch until "ready", then Ctrl-C (container keeps running)
   ```

   The service now listens on `127.0.0.1:4319` only. The named volume `th-data` holds `/data/th.db` and
   `/data/uploads`, so **redeploys (`docker compose up -d --build`) never wipe the DB or blobs.**

4. **Seed a project** the first time (creates the "Demo" project + ingest key inside the volume's DB):

   ```bash
   docker compose exec web pnpm --filter @th/db seed
   # → seed: project "Demo" (id=...)
   ```

   Seed does not print credentials. Sign in to the dashboard to manage project keys.

---

## B. Expose qa.ihor.work through the Cloudflare tunnel

The tunnel service is `cloudflared-erental`. Edit `~/.cloudflared/config.yml` and add an ingress rule for the
new hostname **above** the catch-all `http_status:404` rule (order matters — first match wins):

```yaml
ingress:
  # ... existing erental rules ...
  - hostname: qa.ihor.work
    service: http://localhost:4319
  # keep this LAST:
  - service: http_status:404
```

Then add the DNS route (once) and restart the tunnel:

```bash
cloudflared tunnel route dns erental qa.ihor.work   # idempotent; skip if the CNAME already exists
sudo systemctl restart cloudflared-erental
```

Verify: `curl -I https://qa.ihor.work` should return a Next.js response, not a 404 from Cloudflare.

---

## C. Build the extension with the prod collector URL

The WXT extension takes its default board address from `VITE_TH_COLLECTOR`. The popup can override it.

```bash
cd apps/extension
VITE_TH_COLLECTOR=https://qa.ihor.work npm run zip
```

Load `apps/extension/.output/chrome-mv3/` in Developer mode on `chrome://extensions`.
For a tester, issue a single-use code at `/browsers` and enter it in the popup within 24 hours.
For the owner, sign in and open `/extension/owner` in the same profile.

### Код подключения без браузера

На хабе укажите абсолютный путь проекта агента из `~/.claude.json`. Скрипт берёт
`TH_COLLECTOR` и `TH_INGEST_KEY` из `projects[путь].mcpServers.tester-huester.env`.
Общие настройки допустимы только при совпадении непустого `TH_AGENT`.

```bash
scripts/pair-code.py --project-dir /srv/projects/shop --list
scripts/pair-code.py --project-dir /srv/projects/shop --user "Анна" --secret shop-browser --session "$SESSION_ID"
```

`GET /api/browser/code` показывает пользователей проекта без кодов. При совпадении имён передайте
в `--user` ID из списка. `POST /api/browser/code` выпускает код для активного пользователя.
Оба запроса требуют ключ записи в `x-ingest-key`. Подключённый браузер получит доступ ко всем
проектам, назначенным этому пользователю на `/browsers`.

Скрипт передаёт код в хранилище хаба и показывает срок по Будапешту. Код одноразовый, действует
24 часа. Новый выпуск сразу отменяет прежний код, сохраняя подключённые браузеры. Если запись
в хранилище не удалась, устраните причину и повторите выпуск.

---

## D. Connect the MCP server to your project chat

The MCP is stdio and runs wherever the agent runs — **not** on hermes. Point it at the same SQLite file the web
service writes. Two setups:

- **Local (dev):** the MCP defaults to the repo-root `th.db`, so no `SQLITE_FILE` is needed if you run it from
  the repo.
- **Against the prod DB:** copy the DB file down from the volume, or run the MCP on hermes with
  `SQLITE_FILE=/var/lib/docker/volumes/tester-huester_th-data/_data/th.db` (path may vary — confirm with
  `docker volume inspect tester-huester_th-data`).

Drop a `.mcp.json` in the consuming project (an example lives beside it as `.mcp.example.json` once you create
one — the shape is):

```json
{
  "mcpServers": {
    "tester-huester": {
      "command": "pnpm",
      "args": ["--filter", "@th/mcp", "start"],
      "cwd": "/absolute/path/to/tester-huester",
      "env": {
        "SQLITE_FILE": "/absolute/path/to/th.db",
        "TH_PROJECT_KEY": "<project read key>"
      }
    }
  }
}
```

- `SQLITE_FILE` — the DB the web service writes (must match, or the MCP sees no reports).
- `TH_PROJECT_KEY` scopes the MCP to one project. Remote MCP uses `x-project-key` for reads and scoped writes.
  It also needs `TH_INGEST_KEY` from the same project for `create_task`.

The MCP exposes `list_reports`, `get_report`, `set_status`, and `get_repro_steps` — the agent pulls captured QA
reports, reads screenshot URL + note + repro steps, and triages status.

---

## E. Where the secrets/keys come from

`OWNER_DELEGATE_KEY` is an optional, separate random secret of at least 32 characters, held only by the hub
and the web service; never give it to project agents. The hub sends it as `x-th-owner-delegate` on
`PATCH /api/reports/[id]` with `x-project-key` to decide as `owner` on any ticket in that project, or to
transfer its holder with `takenBy` (an existing active roster handle, including `owner`). The project read
key and ticket scope are still required. An unset/short secret disables delegation; an invalid supplied
header returns `403 bad_owner_delegate`, and `takenBy` without delegation returns `403 owner_only`.

- **`DASH_PASSWORD`** — you choose it; set it in `~/tester-huester/.env` on hermes (step A.2). It gates the
  dashboard. Rotate by editing `.env` and `docker compose up -d` (no rebuild needed).
- **Project keys** are generated on the board. The first 0.3.1 schema upgrade rotates the publicly distributed
  demo ingest key and invalidates reusable pairing codes. Previously paired browser tokens remain valid.
- **Hub digest** callers should pass `TH_DIGEST_KEY` in `x-th-digest-key`. The URL parameter expires 14 days
  after the first schema upgrade. The project read key can still arrive in the legacy `projectKey` parameter.

---

## Redeploy checklist

1. `tar … | ssh …` the updated tree (step A.1).
2. `docker compose up -d --build` on hermes.
3. Volume `th-data` persists → DB + blobs survive.
4. No cloudflared change needed unless the hostname/port changed.
