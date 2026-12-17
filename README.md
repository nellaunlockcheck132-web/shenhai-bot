# ShenHai Bot — Telegram AI bot on Render (Free, Frankfurt, Docker)

Long-polling Telegram bot (grammY) proxying chat to Sarvam Token Factory (`deepseekv4.1-flash-1214`).

## How it works on Render Free

- Docker web service, **Free** instance (512 MB RAM), region **Frankfurt** (next to Telegram Bot API in Amsterdam)
- `hf/health.mjs` listens on `$PORT` (Render default 10000) and answers `ok` on `/` — health check + keep-alive target
- Render Free spins the service down after **15 minutes without inbound HTTP traffic** → ping `https://<service>.onrender.com/` every 5–10 minutes (cron-job.org, UptimeRobot, or a Cloudflare Worker cron). The ping also wakes a sleeping service (~1 min cold start)
- 750 free instance hours per month; a 31-day month is 744 h, so keep it to a single service
- Disk is ephemeral: `bot.db` lives in `/tmp/bot/data` and is restored/backed up to a private HF Dataset via `hf/sync-db.mjs` (every 5 min) when `HF_TOKEN` + `HF_DB_REPO` are set

## Deploy

1. Push this folder to a GitHub repo (e.g. `shenhai-bot`).
2. Render Dashboard → **+ New → Blueprint** → connect the repo → Render reads `render.yaml` → **Apply**.
   Or manually: **+ New → Web Service** → repo → Runtime **Docker**, Region **Frankfurt**, Instance Type **Free**, Health Check Path `/`.
3. Add environment variables (Render → service → Environment):

| Key | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | token from @BotFather |
| `OWNER_ID` | your numeric Telegram ID |
| `AI_API_KEY` | Sarvam API key (`sk_...`) |
| `HF_TOKEN` | (optional) HF write token for DB backups |
| `HF_DB_REPO` | (optional) `<username>/bot-db`, private Dataset |

Defaults already in `src/core/config.js`: `AI_BASE_URL=https://api.sarvam.ai/v2`, `AI_MODEL=deepseekv4.1-flash-1214`,
`AI_REASONING_EFFORT=none`, `AI_AUX_MODEL=glm5.3-flash`, `AI_VISION_MODEL=glm5.3-flash`,
`AI_AUX_REASONING_EFFORT=low`, `AI_VISION_REASONING_EFFORT=low`, `AI_MAX_TOKENS=1024`.

4. Stop the old bot instance on the phone (otherwise `409 Conflict`).
5. Keep-alive: cron-job.org job → URL `https://<service>.onrender.com/` → every 5–10 min (must be < 15 min).
6. Check Render logs: `[health] listening on 0.0.0.0:10000`, `[db-sync] ...`, `probe: primary ok (14 models)`, `long polling started`.

## Files

- `Dockerfile` — node:24-bookworm-slim + ffmpeg + yt-dlp, runs `hf/entry.sh`
- `render.yaml` — Blueprint (free plan, frankfurt, health check `/`)
- `hf/entry.sh` — optional db restore → health server → optional db backup loop → bot
- `hf/health.mjs` — tiny HTTP server on `$PORT`
- `hf/sync-db.mjs` — `restore` / `backup` / `loop` bot.db ↔ private HF Dataset
