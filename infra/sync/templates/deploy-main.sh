#!/bin/bash
# Install on the host as a root-owned SSH forced command. No remote arguments,
# shell scripts, Compose settings, paths or archives are accepted.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
root=/opt/nomi-sync
cd "$root"

function receive_binary {
  local header
  IFS= read -r -t 20 -n 160 header
  [[ "$header" =~ ^([1-9][0-9]{0,14})\ ([0-9a-f]{40})\ ([0-9a-f]{64})$ ]] || return 1
  run=${BASH_REMATCH[1]}
  revision=${BASH_REMATCH[2]}
  digest=${BASH_REMATCH[3]}
  # Bound the uncompressed binary even for a malformed upload.
  (ulimit -f 98304; timeout 240 gzip -dc > "$work/nomi-sync")
  echo "$digest  $work/nomi-sync" | sha256sum -c --status
}

function ready {
  for _ in {1..40}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:$1/health" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}

function route {
  install -m 0644 "$1" "$site.next" &&
    mv -f "$site.next" "$site" &&
    nginx -t && systemctl reload nginx && sleep 2
}

function select_release {
  ln -s "$1" "$root/next" && mv -Tf "$root/next" "$root/current"
}

function rollback {
  # Do not withdraw the working candidate until the previous backend responds.
  if [[ "$switched" == yes ]]; then
    cp -p "$work/previous.env" local/env.restore &&
      mv -f local/env.restore local/.env &&
      select_release "$previous" &&
      ./compose up -d --no-deps --no-build sync &&
      ready 8089 || return 1
  fi
  if [[ "$routing" == yes ]]; then route local/nginx.conf || return 1; fi
}

function cleanup {
  local result=$?
  trap - EXIT
  set +e
  if (( result != 0 )) && ! rollback; then
    echo 'Rollback requires attention. Retaining candidate and host logs.'
    exit 1
  fi
  if [[ "$started" == yes ]]; then docker stop -t 20 "$candidate" >/dev/null; fi
  rm -rf "$work"
  exit "$result"
}

function deploy {
  local image="nomi-sync:main-$revision" release="$root/releases/main-$revision"
  previous=$(readlink -e current)
  site=$(readlink -e local/site)
  cmp local/nginx.conf "$site"
  sed 's/127\.0\.0\.1:8089/127.0.0.1:18089/g' local/nginx.conf > "$work/candidate.conf"
  grep -q '127.0.0.1:18089/' "$work/candidate.conf"
  [[ ! -e "$root/next" && ! -L "$root/next" ]]
  if [[ -f local/main-run ]]; then
    read -r last deployed <local/main-run
    if (( run <= last )); then
      [[ "$revision" == "$deployed" ]] || return 1
      ready 8089
      return
    fi
  fi
  # Keep the host-controlled runtime and operational files out of the upload.
  mkdir "$work/build"
  mv "$work/nomi-sync" "$work/build/"
  cat > "$work/build/Dockerfile" <<DOCKER
FROM nomi-sync-runtime:local
COPY --chmod=0755 nomi-sync /usr/local/bin/nomi-sync
LABEL org.opencontainers.image.revision="$revision"
DOCKER
  docker build --network=none --pull=false -q -t "$image" "$work/build"
  [[ $(docker run --rm --network none --entrypoint sha256sum "$image" /usr/local/bin/nomi-sync) == "$digest  /usr/local/bin/nomi-sync" ]]
  local status
  status=$(NOMI_SYNC_IMAGE="$image" ./compose run --no-deps --rm -T sync preflight)
  if [[ "$status" == migration-required ]]; then
    ./daily-backup
    NOMI_SYNC_IMAGE="$image" ./compose run --no-deps --rm -T sync migrate
    status=$(NOMI_SYNC_IMAGE="$image" ./compose run --no-deps --rm -T sync preflight)
  fi
  [[ "$status" == ready ]]
  exec 8>backups/.daily.lock
  flock -w 1800 8
  cp -p local/.env "$work/previous.env"
  sed "s|^NOMI_SYNC_IMAGE=.*|NOMI_SYNC_IMAGE=$image|" local/.env > "$work/next.env"
  grep -Fxq "NOMI_SYNC_IMAGE=$image" "$work/next.env"
  mkdir -p "$release"
  cp -a "$previous/infra" "$previous/scripts" "$release/"
  echo "$digest" >"$release/binary.sha256"
  NOMI_SYNC_IMAGE="$image" ./compose run --no-deps --rm -d -T --name "$candidate" -p 127.0.0.1:18089:8089 sync
  started=yes
  ready 18089
  routing=yes
  route "$work/candidate.conf"
  switched=yes
  mv -f "$work/next.env" local/.env
  select_release "$release"
  ./compose up -d --no-deps --no-build sync
  ready 8089
  [[ $(docker exec "$(./compose ps -q sync)" sha256sum /usr/local/bin/nomi-sync) == "$digest  /usr/local/bin/nomi-sync" ]]
  route local/nginx.conf
  printf '%s %s\n' "$run" "$revision" >"$work/main-run"
  mv -f "$work/main-run" local/main-run
  switched=no
  routing=no
}

exec 9>local/deploy.lock
flock -w 60 9
work=$(mktemp -d "$root/local/incoming.XXXXXXXX")
started=no switched=no routing=no
candidate=nomi-main-candidate
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
receive_binary
exec </dev/null
# The public Actions job only sees a short receipt. Host diagnostics stay private.
exec 3>&1
exec >>local/deploy.log 2>&1
printf '%s main %s run %s\n' "$(date -u +%FT%TZ)" "$revision" "$run"
deploy
echo "Healthy main $revision sha256 $digest" >&3
