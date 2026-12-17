#!/bin/sh
set -e

mkdir -p /tmp/bot/data /tmp/bot/logs /tmp/bot/temp /tmp/bot/sync

# Optional: restore bot.db from a private HF Dataset repo before the bot starts
if [ -n "$HF_TOKEN" ] && [ -n "$HF_DB_REPO" ]; then
  node /app/hf/sync-db.mjs restore || echo "[hf] db restore skipped/failed"
fi

# Tiny HTTP server on 7860 so HF Spaces sees an open port (also used for keep-alive pings)
node /app/hf/health.mjs &

# Optional: periodic backup of bot.db to the HF Dataset repo
if [ -n "$HF_TOKEN" ] && [ -n "$HF_DB_REPO" ]; then
  node /app/hf/sync-db.mjs loop &
fi

exec node --max-old-space-size=1024 /app/src/index.js
