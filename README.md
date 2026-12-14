# UptimEdge

**Serverless uptime monitoring & multi-status-page platform running on a single Cloudflare Worker + D1.**

> Inspired by [Uptime Kuma](https://github.com/louislam/uptime-kuma) and [lyc8503/UptimeFlare](https://github.com/lyc8503/UptimeFlare).

UptimEdge is built from the ground up for **zero-file-edit fork & deploy** on Cloudflare Workers:

- **Single Cloudflare Worker** — Serves the Vue 3 SPA (Workers Static Assets), REST API, Cron Triggers, and optional geo-checking Durable Object from one Worker. No Cloudflare Pages, no second Worker, no Terraform, no GitHub Actions required.
- **Zero Repo File Edits** — All monitors, groups, status pages, maintenances, and notification channels live in **Cloudflare D1** (relational SQLite tables, auto-initialized at runtime) and are managed via the built-in `/admin` console. Syncing updates from upstream with GitHub **Sync fork** never conflicts.
- **Automatic D1 Provisioning** — `wrangler.toml` omits `database_id` and enables `keep_vars = true`, so Cloudflare automatically creates and binds D1 on first Git deploy while preserving all Dashboard Secrets across future deployments.

---

## Features

- **4 Monitor Types**
  - **HTTP(S)**: Custom methods, expected status codes, keyword / forbidden keyword checks, **JSON Path assertions**, custom headers & body, redirect control.
  - **TCP Port**: Native socket reachability via `cloudflare:sockets`.
  - **DNS (DoH)**: Check `A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS` records with optional expected-value matching.
  - **Push Heartbeat**: Passive cron / internal service monitoring via `/api/push/<token>?status=up&msg=OK&ping=42`.
- **Uptime Kuma-Style Console (`/admin`)**
  - Modular Vue 3 admin console with dedicated nested routes (`/admin/monitors`, `/admin/status-pages`, `/admin/notifications`, `/admin/maintenances`, `/admin/settings`, with automatic redirects from legacy `?tab=`/`?monitor=` queries).
  - Split-pane dashboard with live search/filters, real-time heartbeat bars, 24h / 7d / 30d / 90d uptime KPIs, Chart.js response-time graphs, 90-day daily uptime strips, and important event logs.
  - Per-monitor **intervals** (`60s` – `24h`, supporting shorthand like `5m`, `2h`, `1d`) and **retries before DOWN** (with accelerated 60s retry probing on `PENDING` state) to eliminate single-glitch false alarms.
  - Live **Test Check** dry-run, **Check Now**, Pause/Resume, Clone, **Redacted-by-default JSON Backup Export/Import** (with opt-in plaintext export toggle), and **WebDAV Cloud Backup** (scheduled & manual push, list, restore, and retention pruning).
- **Geo-Specific Checks (Optional)**
  - `worker://<region>` via bundled SQLite Durable Object (`wnam`, `enam`, `weur`, `eeur`, `apac`, etc.), `globalping://`, or custom HTTP check proxies with local fallback.
- **Per-Monitor Notification Channels**
  - Reusable channels with built-in templates for **Telegram, Discord, Feishu (飞书), DingTalk (钉钉), WeCom (企业微信), Slack, Bark**, and **Custom Webhook**, plus one-click **Send Test**.
  - Supports `${SECRET_NAME}` interpolation from Cloudflare Workers Secrets so exported JSON backups never expose secrets.
- **Multi Status Pages & Badges**
  - Host multiple independent status pages (`/s` for the default page, plus `/s/:slug` and `/status/:slug`), `/s/:slug/incidents`, while `/` serves the Repository Overview landing page, with custom groups, links, sanitized footers, scheduled maintenance notices, and optional per-page passwords.
  - Single-monitor iframe embed (`/#<monitor-id>` or `/s/:slug#<monitor-id>`).
  - Shields.io JSON badges at `/api/badge?id=<monitor-id>&type=status|uptime24h|uptime30d|uptime90d|ping`.

---

## Architecture & Tech Stack

- **Worker / API**: Cloudflare Workers + [Hono](https://hono.dev/) + [Zod](https://zod.dev/) (`@shared/schemas`) + [Drizzle ORM](https://orm.drizzle.team/) + Cloudflare D1 (versioned runtime migrations) + Durable Objects (`RemoteChecker`).
- **Frontend**: Vue 3 + Pinia + Vue Router + Naive UI + Tailwind CSS v4 + Chart.js.

---

## One-Click Fork & Cloudflare Git Deployment (Recommended)

No local Node.js, Wrangler, or GitHub Actions setup needed:

1. **Fork this repository** on GitHub (do **not** edit any files so future `Sync fork` stays conflict-free).
2. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Workers** → **Import a repository**, and select your fork.
3. Configure the build settings:
   - **Build command**: `pnpm install --frozen-lockfile && pnpm run build`
   - **Deploy command**: `npx wrangler deploy`
4. Click **Deploy**. On the first deployment, Cloudflare Automatic Provisioning creates and binds the `uptimedge` D1 database automatically, and UptimEdge initializes all SQLite tables on the first request.
5. Add your admin password:
   - Go to **Worker → Settings → Variables and Secrets**
   - Add a **Secret**: `ADMIN_PASSWORD` = `<your-strong-password>`
   - _(Optional)_ Add `SITE_PASSWORD` to password-protect public status pages globally, or add custom secrets (e.g. `TG_BOT_TOKEN`) to reference as `${TG_BOT_TOKEN}` in monitor/notification configs.
6. Visit `https://<your-worker-domain>/admin`, sign in with `ADMIN_PASSWORD`, and start adding monitors!

### Keeping Up to Date

Whenever new releases are pushed to this repository:

1. Click **Sync fork → Update branch** on your GitHub fork.
2. Cloudflare Workers automatically rebuilds and redeploys — all your D1 data, monitors, and Dashboard Secrets remain intact (`keep_vars = true`).

---

## Local Development

```bash
# Install dependencies (Node 22+ & pnpm)
pnpm install

# Create a local .dev.vars file (git-ignored)
cat << 'EOF' > .dev.vars
ADMIN_PASSWORD=dev-password
EOF

# Start Vite + Cloudflare Workers local dev server (includes local D1 & DO)
pnpm dev
```

Open `http://localhost:5173/admin` and sign in with `dev-password`.

To manually trigger a Cron check in local dev, click **Check All Now** in `/admin` or run `curl "http://localhost:5173/cdn-cgi/handler/scheduled"`.

### Quality & Verification Commands

```bash
pnpm run check          # Typecheck + oxlint + Vitest suite + production Vite build
pnpm run typecheck      # Vue + Worker + test TypeScript checking
pnpm run lint           # oxlint static analysis
pnpm run test:run       # Vitest (node SQLite Worker tests + client happy-dom tests)
pnpm run format:check   # Prettier style check
```

---

## Platform Notes (Cloudflare Workers)

- **Minimum check interval**: 1 minute (Cloudflare Cron Trigger granularity).
- **ICMP Ping**: Not supported in Cloudflare Workers; use TCP Port, HTTP(S), DNS, or Push monitors instead.
- **Self-signed TLS certificates**: Cloudflare `fetch()` enforces standard TLS certificate verification.

---

## Credits & License

- Originally derived from and inspired by [lyc8503/UptimeFlare](https://github.com/lyc8503/UptimeFlare) (Apache-2.0).
- Dashboard UX & heartbeat concepts inspired by [louislam/uptime-kuma](https://github.com/louislam/uptime-kuma).
- Licensed under the [Apache License 2.0](./LICENSE).
