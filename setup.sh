#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
domain=${1:-}
if [ -z "$domain" ] || ! printf '%s\n' "$domain" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'; then
  echo 'Usage: sh setup.sh papers.example.org' >&2
  exit 1
fi
if [ -e .env ] || [ -e private ]; then
  echo 'Existing configuration detected. Refusing to overwrite keys.' >&2
  exit 1
fi
command -v openssl >/dev/null
docker compose version
mkdir -m 700 private
openssl rand -hex 32 > private/master_key
openssl rand -hex 32 > private/setup_token
# Docker mounts these two files read-only as secrets. Their parent is owner-only.
chmod 444 private/master_key private/setup_token
printf 'PRISM_DOMAIN=%s\n' "$domain" > .env
touch private/ai.env
docker compose config -q
echo 'Configuration ready. Keep private/ and .env outside version control.'
echo 'Run docker compose up -d --build --wait --wait-timeout 300'
echo 'Open https://'"$domain"' and use the setup token from private/setup_token once.'
