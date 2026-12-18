#!/bin/sh
set -eu
if [ "$#" != 1 ] || [ ! -f "$1" ]; then
  echo 'Usage: sh restore.sh /path/to/data.pwb' >&2
  exit 1
fi
case "$1" in
  /*|[A-Za-z]:/*) archive=$1 ;;
  *) archive=$PWD/$1 ;;
esac
exec sh "$(dirname "$0")/backup.sh" --restore "$archive"
