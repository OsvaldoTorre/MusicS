#!/bin/bash
set -e
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "Falta el archivo .env. Copiá .env.example a .env y completá ADMIN_USER y ADMIN_PASSWORD."
  exit 1
fi

git pull
docker compose up -d --build
docker compose logs --tail=20
