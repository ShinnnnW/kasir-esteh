# Backend Kasir Es Teh — Node 22 (spec bagian 2)
FROM node:22-bookworm-slim AS build
WORKDIR /app
# openssl dibutuhkan Prisma; python3/make/g++ cadangan bila argon2
# harus dikompilasi dari sumber.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY package.json ./
USER node
EXPOSE 3000
# Migrasi dulu, baru server (prisma CLI ada di dependencies supaya tetap
# ada setelah prune). Di Render, dockerCommand di render.yaml memakai
# perintah yang sama. Port mengikuti env PORT (Render menyuntikkannya).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/server.js"]
