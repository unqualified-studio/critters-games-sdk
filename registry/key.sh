#!/usr/bin/env bash
set -euo pipefail
pass="$(openssl rand -hex 32)"
printf 'publisher:{SHA}%s\n' "$(printf %s "$pass" | openssl dgst -sha1 -binary | openssl base64 -A)" > "$1"
printf 'publisher:%s' "$pass" | openssl base64 -A
