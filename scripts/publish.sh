#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
registry="${REGISTRY:-https://npm.pkg.github.com}"
host="${registry#*://}"
export HOME="$(mktemp -d)"
trap 'rm -rf "$HOME"' EXIT
printf '@unqualified-studio:registry=%s\n//%s/:_authToken=%s\n' "$registry" "$host" "$NODE_AUTH_TOKEN" > "$HOME/.npmrc"
for dir in packages/sdk packages/tools; do
  name="$(jq -r .name "$dir/package.json")"
  version="$(jq -r .version "$dir/package.json")"
  code="$(curl -sS -o "$HOME/info.json" -w '%{http_code}' -H "Authorization: Bearer $NODE_AUTH_TOKEN" "$registry/${name/\//%2F}")"
  case "$code" in
    200) if jq -e --arg v "$version" '.versions[$v]' "$HOME/info.json" >/dev/null; then echo "$name $version уже опубликован"; continue; fi ;;
    404) ;;
    *) echo "Реестр ответил $code на запрос $name" >&2; exit 1 ;;
  esac
  (cd "$dir" && bun publish --registry "$registry")
done
