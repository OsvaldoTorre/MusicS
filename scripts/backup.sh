#!/bin/bash
# Respaldo de data/app.db. No hace falta parar el servidor.
set -e
cd "$(dirname "$0")/.."
node server/backup.mjs "$@"
