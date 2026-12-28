FROM node:22-alpine

WORKDIR /app

COPY package.json server.mjs index.html balance.js manifest.webmanifest sw.js ./
COPY assets ./assets
COPY styles ./styles
COPY src ./src

ENV NODE_ENV=production
ENV PORT=8080

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "server.mjs"]
