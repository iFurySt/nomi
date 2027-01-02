# Nomi personal sync server

Independent Go + Cobra + PostgreSQL service for the current document-based Nomi. No household model, SeedX, legacy iOS API, Redis or desktop subprocess dependency.

Personal sync v1 includes automatic desktop sync after sign-in, durable queues, conflicts, bounded history and restoration. Deployment and paired backup instructions: [deployment](../../docs/DEPLOYMENT.md). Each push to `main` deploys the tested server automatically. Local builds and pull requests do not deploy.

## Run locally

Use a dedicated PostgreSQL database, never the retired family database. Requires Go 1.26.1+.

```sh
export NOMI_SYNC_DATABASE_URL='postgres://USER:PASSWORD@127.0.0.1:5432/nomi_sync?sslmode=disable'
export NOMI_SYNC_OBJECT_DIR='/persistent/nomi-sync/objects'
go run ./cmd/nomi-sync migrate
# Pipe a private password from a password manager or interactive input, not a CLI argument.
go run ./cmd/nomi-sync create-user --email you@example.com --password-stdin
go run ./cmd/nomi-sync serve --addr 127.0.0.1:8089
```

`serve` requires prior migration; migrations are transactional and checksummed. Remote access requires an HTTPS reverse proxy. The default listener is loopback. No public account registration; provision private users with the CLI. Login passwords are bcrypt-hashed; opaque device tokens are stored as hashes and can be revoked independently. Login is rate-limited by direct peer address; untrusted forwarding headers are ignored.

Each device session starts with a 30-day lifetime. Once 24 hours have elapsed since issuance or renewal, the next valid authenticated request extends that session to 30 days from database time. A normal macOS or iOS sync poll qualifies, including an empty pull. The token and session ID stay the same. Login returns the initial deadline in `expiresAt`. Use `GET /v1/sessions` for current deadlines. Expired or revoked sessions cannot be renewed. Browser sign-in requests and native identity challenges still expire in five minutes.

Desktop browser sign-in supports password and configured Google / Apple identities. Both platforms use the same provider-subject mappings. Website client credentials and exact callback URLs are documented in [deployment](../../docs/DEPLOYMENT.md).

## Read-only note sharing

For a standalone Go release, run `pnpm --filter @nomi/web build:reader` from the workspace root **before** building the binary. The Go embed includes the result. The normal `pnpm build` and multi-stage Docker build both run this step. Rebuild and redeploy the service to publish changes to shared React components.

Migrations 008 and 009 enable [single-note links](../../docs/design-docs/readonly-share.md). The authenticated owner can GET, PUT (JSON body with current `cursor` and optional `full: true`) or DELETE `/v1/spaces/{space}/shares/{note}`. GET returns an empty token when private. Repeated PUT returns the same token while active. Deleting the note revokes it in the sync transaction. Paired backups exclude grants. Full links include validated interactive blocks, placed canvas content and downloadable original file attachments. Previously issued grants and old clients retain the restricted projection. Changing scope requires revoking and recreating a grant.

The reader at `/s/#<code>` uses a 22-character Base64URL code from 16 random bytes. Forward the site’s `/s/` to the service unchanged. Keep the usual `/api/` proxy for data. The reader sends `Authorization: Share <code>` for GET requests to `/api/share/content`, `/api/share/image/{key}` and, with a full grant, `/api/share/file/{key}`. It only reads the current projection. Never log the header or full links. After building desktop, run `node scripts/check-sync-package.mjs --share --backup` for an isolated round trip.

## Diagnostic reports

Migration 007 adds authenticated `POST /v1/diagnostics` for explicit desktop submissions. A successful request returns a random report ID. Only the operator CLI can look up reports with `nomi-sync diagnostic "$REPORT_ID"`. The 14-day lookup window, cleanup and private access procedure are described in the [deployment guide](../../docs/DEPLOYMENT.md#同步诊断报告).

## Attachment storage

Disk remains the default. Set `NOMI_SYNC_OBJECT_BACKEND=r2` with the four bucket-specific settings in the [R2 deployment guide](../../docs/DEPLOYMENT.md#cloudflare-r2-原件存储) to use private R2 through the same authenticated API. The server, backup, restore and verification commands share this setting. Migrate and verify all existing originals before switching. The live integration test requires explicit opt-in and a dedicated development bucket.

## Verification

From repository root:

```sh
./scripts/test-sync-server.sh
node scripts/check-sync-package.mjs
node scripts/check-sync-package.mjs --backup
# macOS: two isolated Electron clients, no real user documents
node scripts/check-sync-package.mjs --desktop
```

Starts a disposable loopback PostgreSQL 18 container, runs Go integration tests with the race detector, then removes only that test container. Tests use independent schemas and synthetic data. To use an existing **test-only** database set `NOMI_SYNC_TEST_DATABASE_URL`; no production database should be supplied. `go test` without that variable explicitly skips database integration cases.

## Protocol

Every protected route is under `/v1/` and requires `Authorization: Bearer <device token>`; permission checks use the authenticated owner. URLs identify a space but never confer access. Unsupported routes also require authentication. No browser cookie session or public static file directory.

- `POST /auth/login`: `{email,password,deviceId,deviceName}` → `{user,sessionId,deviceId,token,expiresAt}`.
- `POST /auth/native/challenge` and `POST /auth/native/exchange` accept Apple or Google identity proofs. A five-minute nonce is bound to the provider, device and optional signed-in session. A returning provider subject restores its original Nomi user. On first sign-in, a verified email from the signed token selects an existing user or creates a passwordless user. The website uses the same lookup. Configure the Google iOS audience with `NOMI_GOOGLE_IOS_CLIENT_ID`.
- `GET /v1/identities` lists providers linked to the authenticated user.
- `GET /v1/me`, `GET /v1/sessions`, `DELETE /v1/sessions/{id}`.
- `GET /v1/spaces`, `POST /v1/spaces`: `{name}` creates a private library. On first sign-in clients use `POST /v1/spaces?ifEmpty=1`. A concurrent creation returns 409 `spaces_exist`; clients re-list the libraries and join the one that was created.
- `GET /v1/spaces/{space}/snapshot`: repeatable-read `{protocol,cursor,records}`.
- `GET /v1/spaces/{space}/changes?after=0&limit=50`: ordered **whole commit batches**, `{protocol,cursor,hasMore,changes}`; limit 1–100, also byte-bounded; a commit is never split.
- `POST /v1/spaces/{space}/commit`: `{protocol:"nomi-sync/v1",requestId,mutations:[{kind,id,baseVersion,deleted,data}]}` → `{sequence,versions}`.
- `GET /v1/spaces/{space}/history/{kind}/{id}`: previous versions, newest first; `?before=VERSION&limit=50` (exclusive cursor, 1–500). Each page is byte-bounded; continue from its last version until empty.

Record kinds: `document` (native document header, excluding revision/content arrays, plus `noteOrder`), `note` (native note without block order), `order` (`{id:noteId,blocks:[...]}`), `block` (native block), `asset` (native asset metadata), `board` (native board). Shared block IDs occur once in a space. A library mirrors a native CanvasDocument, not one remote space per note. Native `document.home` IDs can repeat across isolated spaces.

Version 0 means not created; deleted IDs retain a version and require explicit current-version restoration. Order and parent changes are validated against the post-commit graph. A conflicting batch returns 409 `conflict` with a bounded sample of current competing entities and applies nothing. A request ID is immutable; replay returns the original receipt even after subsequent edits. Changing its payload returns `request_reused`.

Postgres stores Markdown `source` in a `text` column and other payload in `jsonb`. A space row lock serializes commit watermarks; no auto-increment/commit-order gap can hide a change. Old content is archived in the same transaction; semantic no-ops create no version or change event. Desktop and iOS request `snapshot?page=1` and continue with `cursor`, `kind` and `id` from the previous page while `hasMore` is true. Pages carry up to 256 records and target 4 MiB. A changed watermark yields 410 and requires restarting the snapshot. The legacy single-response endpoint remains available. An atomic change too large for an incremental page also requires a snapshot. The default 32 MiB per-space budget counts live JSON metadata and Markdown. Configure it with `serve --library-budget-mib`. Original bytes, history and tombstones are accounted separately. Atomic commits accept up to 48 MiB. Existing Markdown source-only edits validate the touched block versions and metadata without loading unrelated entities. Current Nomi native content budgets still apply when importing to the renderer. Server validates IDs, JSON budget, native block discriminators and references; native DSL/render validation remains required at the client trust boundary.

Objects must be ready before committing asset metadata. Authenticated `POST /v1/spaces/{space}/missing-objects` accepts an array of at most 256 SHA-256 digests and returns the missing subset. `PUT /v1/spaces/{space}/objects/{sha256}` streams originals (max 20 MiB), checks digest and size, and durably publishes before recording readiness. Authenticated `GET` / `HEAD` on the same path support download and byte ranges. Disk objects use a private persistent directory, confined paths and immutable content-addressed writes. Asset IDs keep immutable hash, size and MIME identity even across deletion/restoration. No physical object GC is enabled. The package smoke command runs an isolated server/database with two synthetic native document directories and verifies asset hashes, native roundtrip and one-block incremental edits. Unknown protocol/schema/block types fail rather than being rewritten. JSON formatting is not preserved; Markdown source is.

## Retention and recovery

`nomi-sync maintain` reports candidates; `--apply` prunes. The server also runs maintenance on startup and every 24 hours. Each entity keeps the union of the latest 50 archived versions and every version archived within 30 days. Current versions do not consume that quota. Only a contiguous 90-day-old log prefix is removed; stale cursors return `reset_required`. Tombstones, request receipts and immutable asset identities remain. Object audit reports never-published originals older than seven days; no physical object deletion occurs.

`export-objects` streams a verified tar to stdout; `import-objects` reads a tar from stdin and requires an empty object directory. `verify` checks migrations, live document graphs and every ready original's length/hash. Use the repository backup/restore scripts to pair a PostgreSQL dump with originals and a SHA-256 manifest. A complete tar without the matching database dump is not a library backup.

Operational logs contain only operation, HTTP status and duration, never request content or credentials. The client settings show pending/error/conflict state and last synchronization. This is a private beta service: provision accounts explicitly, monitor disk/database growth, and keep off-host encrypted backups before real use.

Authenticated `DELETE /v1/me` with JSON `{"confirm":"DELETE"}` permanently deletes the caller's account and cloud libraries and invalidates their sessions. Attachment directories are queued for durable removal and retried by the service. Account deletion never accepts a caller-supplied user ID. Use the paired backup script for consistency across account deletions.

## Publishing

The optional publisher runs inside `nomi-sync serve`. Apply migration 010 even when publishing is disabled. Set `NOMI_PUBLISHING_CONFIG` to a read-only JSON file following [the template](../../infra/sync/templates/publishing.example.json). Missing configuration disables delivery. Unknown fields and incomplete channel settings fail startup.

- `internal/syncserver` authenticates each request. `cmd/nomi-sync/publishing.go` registers configured channels.
- `internal/publishing` handles target discovery, request validation, version checks and PostgreSQL receipts. Each adapter in its own subpackage handles one platform. Only `wechat` is enabled today. Blog and Substack still run on desktop.
- `GET /v1/publishing/channels` returns a map keyed by channel, limited to the current account. Each value contains `destination` and `actions`. URLs below assume the same base URL as sync.
- `POST /v1/publishing/{channel}` takes `op` (`history` or `send`), `destination` (legacy WeChat clients use `appId`) and `note` (lowercase SHA-256 of UTF-8 compact JSON `[documentId,noteId]`). History returns newest first. A send adds a lowercase UUIDv4 `id`, `version` (64 lowercase hex digits), `action`, `title`, `content` and `images`. For desktop compatibility, hash the exact UTF-8 JSON snapshot of title and ordered parts as produced by [article.ts](../../packages/host/src/publishing/article.ts). WeChat accepts rendered HTML with `src="nomi-image:<sha256>"` and a digest-to-base64 image map. Request limit is 40 MiB, image total 20 MiB. Only explicit `publish` submits for release.
- Use the same ID to recover the original receipt. Only retry a definitive failure, using a fresh ID with `retryOf` set to the last failed attempt. Preserve the exact action and version. If the result is `unknown`, check history and the platform before any further action. The database stores receipt metadata only. Backups contain these receipts, so reconcile newer deliveries after restoring an older backup.
- WeChat validates all images before uploading up to four at a time. Delivery has a three-minute deadline. After 35 seconds the request can return the original `unknown` receipt with `pendingUntil` (Unix milliseconds). Poll history by attempt ID until the field disappears or the deadline passes. An unresolved receipt still requires manual verification. A failed receipt can include `stage` (`token`, `images`, `draft`, `submit`, or `timeout`) and the platform error code. No raw platform messages are stored.
