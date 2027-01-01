#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
repo=unqualified-studio/critters-games-sdk
gh auth status >/dev/null
auth="$(COPYFILE_DISABLE=1 tar -cz compose.yaml config.yaml npm.caddy key.sh setup.sh | ssh neowise.uz \
  "set -e; d=\$(mktemp -d); trap 'rm -rf \$d' EXIT; tar -xz -C \$d; sudo bash \$d/setup.sh ${1:-}")"
if [ -n "$auth" ]; then
  printf %s "$auth" | gh secret set NPM_AUTH -R "$repo"
  echo "Ключ публикации записан в секреты $repo"
fi
