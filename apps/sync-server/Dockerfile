FROM node:24-bookworm-slim AS reader
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
COPY packages/platform/package.json packages/platform/
RUN corepack enable && pnpm install --frozen-lockfile --ignore-scripts
COPY apps/web/ apps/web/
COPY packages/ packages/
COPY scripts/pdf-assets.mjs scripts/
RUN pnpm --filter @nomi/web build:reader

FROM golang:1.26.1-alpine AS build
WORKDIR /src
COPY apps/sync-server/go.mod apps/sync-server/go.sum ./
RUN go mod download
COPY apps/sync-server/ ./
COPY --from=reader /repo/apps/sync-server/internal/syncserver/reader/dist/ internal/syncserver/reader/dist/
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /nomi-sync ./cmd/nomi-sync
FROM alpine:3.23
RUN apk add --no-cache ca-certificates && addgroup -g 10001 nomi && adduser -D -u 10001 -G nomi nomi && mkdir -p /data/objects && chown -R nomi:nomi /data
COPY --from=build /nomi-sync /usr/local/bin/nomi-sync
USER 10001:10001
ENTRYPOINT ["nomi-sync"]
