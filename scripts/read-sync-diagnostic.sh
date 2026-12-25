#!/usr/bin/env bash
# Read one report through the private sync service. No network lookup by default.
set -euo pipefail
if [[ $# != 2 || ! "$2" =~ ^NOMI-[A-Z2-7]{16}$ ]]; then
  echo 'Usage: read-sync-diagnostic.sh --amoylab|--local NOMI-XXXXXXXXXXXXXXXX' >&2
  exit 2
fi
case "$1" in
  --amoylab)
    exec ssh -T -o BatchMode=yes amoylab "cd /opt/nomi-sync/current && docker compose --env-file /opt/nomi-sync/.env -f infra/sync/compose.yml -f infra/sync/amoylab/compose.yml exec -T sync nomi-sync diagnostic $2"
    ;;
  --local)
    exec "${NOMI_SYNC_BINARY:-nomi-sync}" diagnostic "$2"
    ;;
  *) echo 'Choose --local or --amoylab.' >&2; exit 2 ;;
esac
