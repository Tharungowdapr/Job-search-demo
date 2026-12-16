# Deploy Northstar (local, cloud, or both)

Mode switch lives in `data/settings.mode` (`local`, `cloud`, `both`), exposed by
`POST /api/settings/mode`. When both modes are on, a database lease plus
`lastScheduledRunKey` decides who runs each daily job, so nothing runs twice.

## 1. Neon (shared database)

1. Create a project at https://console.neon.tech and open **Connection String**.
2. Copy the pooled `postgresql://...` string.
3. Keep it only in local `.env` (`DATABASE_URL=...`) or GitHub secrets. Never
   commit it.
4. Start Northstar once locally with `DATABASE_URL` set. Northstar applies
   `db/migrations/*.sql` and migrates `data/workspace.json` into the database
   after writing a backup under `data/backups/`.

Rollback of the migration:

```js
import {
  createWorkspaceStore,
  rollbackWorkspaceMigration,
} from "./storage/index.mjs";
const store = createWorkspaceStore({ dataDir: "data" });
await rollbackWorkspaceMigration({
  store,
  backupPath: "data/backups/<file>.json",
});
```

## 2. GitHub Actions (schedules + apply/mail workers)

1. Push the repository to GitHub.
2. Add repository **Secrets**: `DATABASE_URL`, `LLM_VAULT_KEY` (32-byte key),
   `NTFY_TOPIC`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
   `SLACK_WEBHOOK_URL`, `APPROVAL_LINK_SECRET`, `GMAIL_CLIENT_ID` and any
   provider keys you use.
3. Add repository **Variables** (optional): `NTFY_SERVER`, `PUBLIC_URL`.
4. Workflows: `.github/workflows/agent-daily.yml` (cron 02:30 UTC + manual
   dispatch with `daily|apply|mail`) and `.github/workflows/agent-mail.yml`
   (every 4 hours). Playwright browsers are cached. Failures send an ntfy
   alert when `NTFY_TOPIC` exists.
5. Run `Agent daily` once with **Run workflow** to confirm the run log.

## 3. Render (optional hosted UI, free web service)

Free Render web services sleep after idle time and have no persistent disk.
All workspace state must live in Neon; resume originals should use the `blobs`
table helper or external object storage (for example Cloudflare R2).

1. Create a **Web Service** from this repository.
2. Build command: `npm ci`. Start command: `node server.mjs`.
3. Environment variables:
   - `DATABASE_URL` = Neon pooled URL
   - `LLM_VAULT_KEY` = 32-byte base64 key
   - `NORTHSTAR_HOST=0.0.0.0`
   - `NORTHSTAR_PUBLIC_HOST=<your-service>.onrender.com`
   - `NORTHSTAR_PASSWORD_HASH` = output of `node scripts/hash-password.mjs "<password>"`
   - `NORTHSTAR_TOTP_SECRET` = base32 secret (optional but recommended)
   - `SESSION_SECRET` = long random string
   - `APPROVAL_LINK_SECRET` = long random string (for signed approve links)
   - Notification secrets as above
4. Open `https://<service>.onrender.com/login`, sign in with password + TOTP code.
5. Scheduling stays in GitHub Actions; Render only serves the UI and API.

## Mode switch

- `local`: daemon + SQLite, schedules run locally.
- `cloud`: GitHub Actions + Neon, disable the local autostart task.
- `both`: both may run; DB leases prevent duplicate daily runs.

## Windows autostart

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-autostart.ps1
```

Uninstall with `scripts/uninstall-autostart.ps1`. Linux: `scripts/install-systemd.sh`.
macOS: `scripts/install-launchd.sh`.
