FROM node:24.21.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node browser-worker/*.mjs ./browser-worker/
COPY --chown=node:node lib/headless-browser.ts lib/memory-headroom.ts lib/web-tools.ts lib/plaintext-credential-policy.ts ./lib/
USER node
EXPOSE 8080
CMD ["node","browser-worker/server.mjs"]
