FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=10000 \
    DATABASE_PATH=/tmp/bot/data/bot.db \
    LOG_DIR=/tmp/bot/logs \
    TEMP_DIR=/tmp/bot/temp

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY config ./config
COPY src ./src
COPY hf ./hf

RUN mkdir -p /tmp/bot/data /tmp/bot/logs /tmp/bot/temp /tmp/bot/sync \
 && chmod +x /app/hf/entry.sh

EXPOSE 10000

CMD ["sh", "/app/hf/entry.sh"]
