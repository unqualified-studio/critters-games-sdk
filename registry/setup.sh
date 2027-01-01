#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
exec 3>&1 1>&2
app=/opt/critters-npm
site=/etc/caddy/sites/npm.caddy

install -d -m 755 "$app" "$app/conf"
install -d -m 750 -o 10001 -g 65533 "$app/conf/storage"
install -m 644 compose.yaml "$app/"
install -m 644 config.yaml "$app/conf/"

auth=
if [ ! -s "$app/conf/htpasswd" ] || [ "${1:-}" = --new-key ]; then
  auth="$(umask 077; bash key.sh "$app/conf/htpasswd.new")"
  chown root:65533 "$app/conf/htpasswd.new"
  chmod 640 "$app/conf/htpasswd.new"
  mv "$app/conf/htpasswd.new" "$app/conf/htpasswd"
fi
docker compose -f "$app/compose.yaml" up -d --force-recreate --wait --wait-timeout 90

if ! cmp -s npm.caddy "$site"; then
  old="$(mktemp)"
  [ ! -f "$site" ] || cp "$site" "$old"
  install -m 644 npm.caddy "$site"
  if ! caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; then
    if [ -s "$old" ]; then install -m 644 "$old" "$site"; else rm -f "$site"; fi
    rm -f "$old"
    exit 1
  fi
  rm -f "$old"
  systemctl reload caddy
fi
echo 'Реестр готов: https://npm.unqualified.uz'
printf %s "$auth" >&3
