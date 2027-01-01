#!/bin/bash
# Exercise the Linux receiver without opening sockets, Docker or a real database.
set -euo pipefail
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export sandbox
mkdir -p "$sandbox"/{local,bin,backups,releases/previous/{infra,scripts}}
sed -e "s|^root=/opt/nomi-sync$|root=$sandbox|" \
    -e "s|^export PATH=|export PATH=$sandbox/bin:|" \
    infra/sync/templates/deploy-main.sh > "$sandbox/receiver"
cd "$sandbox"
ln -s "$sandbox/releases/previous" current
echo 'NOMI_SYNC_IMAGE=nomi-sync:previous' > local/.env
echo 'proxy_pass http://127.0.0.1:8089/;' >local/nginx.conf
cp local/nginx.conf local/site
export digest_under_test
digest_under_test=$(printf binary | sha256sum | cut -d' ' -f1)
cat > bin/mock <<'MOCK'
#!/bin/bash
set -eu
case "${0##*/}:$1" in
  docker:run|docker:exec) echo "$digest_under_test  /usr/local/bin/nomi-sync" ;;
  compose:run)
    if [[ "${*: -1}" == preflight ]]; then
      if [[ -f pending ]]; then echo migration-required; else echo ready; fi
    elif [[ "${*: -1}" == migrate ]]; then
      test -f saved && rm pending
    fi ;;
  compose:ps) echo container ;;
  compose:up)
    if [[ -f fail && $(readlink current) != "$sandbox/releases/previous" ]]; then exit 1; fi ;;
esac
MOCK
chmod +x bin/mock
for cmd in docker nginx systemctl sleep curl; do ln -s mock "bin/$cmd"; done
ln -s bin/mock compose
printf '#!/bin/bash\ntouch saved\n' >daily-backup
chmod +x daily-backup
function send_test_binary {
  { printf '%s %s %s\n' "$1" "$2" "$3"; printf binary | gzip -n; } | bash receiver
}
revision=$(printf '%040d' 1)
other=$(printf '%040d' 2)
if send_test_binary 1 "$revision" "$(printf '%064d' 0)"; then exit 1; fi
touch fail
if send_test_binary 1 "$revision" "$digest_under_test"; then exit 1; fi
cmp local/nginx.conf local/site
grep -qx NOMI_SYNC_IMAGE=nomi-sync:previous local/.env
test "$(readlink current)" = "$sandbox/releases/previous"
test ! -f local/main-run
rm fail
touch pending
send_test_binary 2 "$revision" "$digest_under_test"
test -f saved && test ! -e pending
cmp local/nginx.conf local/site
grep -qx "NOMI_SYNC_IMAGE=nomi-sync:main-$revision" local/.env
if send_test_binary 1 "$other" "$digest_under_test"; then exit 1; fi
grep -qx "2 $revision" local/main-run
test "$(readlink current)" = "$sandbox/releases/main-$revision"
