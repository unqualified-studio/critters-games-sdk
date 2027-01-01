#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
port="${PORT:-4873}"
registry="http://localhost:$port"
mkdir -p "$work/conf/storage"
cp registry/compose.yaml "$work/"
cp registry/config.yaml "$work/conf/"
auth="$(bash registry/key.sh "$work/conf/htpasswd")"
if [ -n "${DOCKER:-}" ]; then
  sudo chown 10001:65533 "$work/conf/storage"
  export PUBLIC_URL="$registry"
  trap 'docker compose -f "$work/compose.yaml" down -t 1; sudo rm -rf "$work"' EXIT
  docker compose -f "$work/compose.yaml" up -d --wait --wait-timeout 90 || { docker compose -f "$work/compose.yaml" logs; exit 1; }
else
  bunx verdaccio@7.2.1 --config "$work/conf/config.yaml" --listen "$port" > "$work/registry.log" 2>&1 &
  pid=$!
  trap 'kill $pid 2>/dev/null || true; rm -rf "$work"' EXIT
fi
for _ in $(seq 120); do curl -sf "$registry/-/ping" >/dev/null && break; sleep 0.5; done
REGISTRY="$registry" NPM_AUTH="$auth" bash scripts/publish.sh
REGISTRY="$registry" NPM_AUTH="$auth" bash scripts/publish.sh

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
pkg="$registry/@unqualified-studio%2Fcritters-sdk"
[[ "$(code -X PUT -H 'content-type: application/json' -d '{"name":"@unqualified-studio/critters-sdk"}' "$pkg")" =~ ^40[13]$ ]]
[[ "$(code -X PUT -H 'content-type: application/json' -d '{"name":"guest","password":"guest-guest"}' "$registry/-/user/org.couchdb.user:guest")" =~ ^4 ]]
[[ "$(code "$registry/react")" =~ ^40[134]$ ]]
[[ "$(code -X DELETE -H "Authorization: Basic $auth" "$pkg/-rev/1")" =~ ^40[13]$ ]]
mkdir "$work/home" && cd "$work"
export HOME="$work/home" BUN_INSTALL="$work/home/.bun" BUN_INSTALL_CACHE_DIR="$work/cache"
printf '@unqualified-studio:registry=%s\n' "$registry" > "$HOME/.npmrc"
bun add -g @unqualified-studio/critters-tools
export PATH="$BUN_INSTALL/bin:$PATH"
for kind in turns realtime; do
  critters new "try-$kind" --no-install $([ "$kind" = realtime ] && echo --realtime)
  for f in AGENTS.md .mcp.json .claude/skills/make-game/SKILL.md .github/workflows/game.yml; do [ -f "try-$kind/$f" ]; done
  (cd "try-$kind" && printf '@unqualified-studio:registry=%s\n' "$registry" > .npmrc && bun install && bun run typecheck && bun run check && bun run demo && critters pack)
done
