# syntax=docker/dockerfile:1.7

# Stage 1: Build ONCE on native host BUILDPLATFORM (no slow QEMU emulation for arm64!)
FROM --platform=$BUILDPLATFORM node:18-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
COPY admin/package.json admin/

RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund || npm install --no-audit --no-fund

COPY shared/ shared/
COPY server/ server/
COPY client/ client/
COPY admin/ admin/

RUN npm run build && npm prune --omit=dev

# Stage 2: Slim multi-arch runtime image (linux/amd64 + linux/arm64)
FROM node:18-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/client/dist ./client/dist
COPY --from=builder /app/admin/dist ./admin/dist

VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "server/dist/index.js"]
