#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
registry="${REGISTRY:-https://npm.unqualified.uz}"
: "${NPM_AUTH:?Нет ключа публикации: выполните registry/install.sh --new-key}"
export HOME="$(mktemp -d)"
trap 'rm -rf "$HOME"' EXIT
token="$(printf %s "$NPM_AUTH" | openssl base64 -d -A | jq -Rc 'split(":") | {name: .[0], password: .[1]}' \
  | curl -fsS -X PUT -H 'content-type: application/json' -H "Authorization: Basic $NPM_AUTH" --data-binary @- "$registry/-/user/org.couchdb.user:publisher" | jq -er .token)"
[ -z "${GITHUB_ACTIONS:-}" ] || echo "::add-mask::$token"
printf '@unqualified-studio:registry=%s/\n//%s/:_authToken=%s\n' "$registry" "${registry#*://}" "$token" > "$HOME/.npmrc"
for dir in packages/sdk packages/tools; do
  name="$(jq -r .name "$dir/package.json")"
  version="$(jq -r .version "$dir/package.json")"
  code="$(curl -sS -o "$HOME/info.json" -w '%{http_code}' "$registry/${name/\//%2F}")"
  case "$code" in
    200) if jq -e --arg v "$version" '.versions[$v]' "$HOME/info.json" >/dev/null; then echo "$name $version уже опубликован"; continue; fi ;;
    404) ;;
    *) echo "Реестр ответил $code на запрос $name" >&2; exit 1 ;;
  esac
  (cd "$dir" && bun publish --registry "$registry/")
done
