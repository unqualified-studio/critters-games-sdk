#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
port="${PORT:-4873}"
registry="http://localhost:$port"
cat > "$work/config.yaml" <<Y
storage: $work/storage
uplinks: { npmjs: { url: https://registry.npmjs.org/ } }
packages:
  '@unqualified-studio/*': { access: \$all, publish: \$all }
  '**': { access: \$all, proxy: npmjs }
log: { type: stdout, format: pretty, level: warn }
Y
bunx verdaccio@6.3.2 --config "$work/config.yaml" --listen "$port" > "$work/registry.log" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null || true; rm -rf "$work"' EXIT
for _ in $(seq 120); do curl -sf "$registry/-/ping" >/dev/null && break; sleep 0.5; done
REGISTRY="$registry" NODE_AUTH_TOKEN=local bash scripts/publish.sh
REGISTRY="$registry" NODE_AUTH_TOKEN=local bash scripts/publish.sh

mkdir "$work/home" && cd "$work"
export HOME="$work/home" BUN_INSTALL="$work/home/.bun" BUN_INSTALL_CACHE_DIR="$work/cache"
printf '@unqualified-studio:registry=%s\n' "$registry" > "$HOME/.npmrc"
bun add -g @unqualified-studio/critters-tools
export PATH="$BUN_INSTALL/bin:$PATH"
for kind in turns realtime; do
  critters new "try-$kind" --no-install $([ "$kind" = realtime ] && echo --realtime)
  (cd "try-$kind" && printf '@unqualified-studio:registry=%s\n' "$registry" > .npmrc && bun install && bun run typecheck && bun run check && bun run demo && critters pack)
done
