#!/bin/sh
# Aplica los permisos correctos a las carpetas data/ y music/ para que el
# contenedor del servidor (que corre como UID 10001) pueda escribir en
# ellas. Sin esto, el escaneo falla con "attempt to write a readonly
# database" (data) y las descargas y las letras .lrc fallan con
# "no se puede escribir en la carpeta de música" (music).
#
# Uso: bash scripts/fix-permissions.sh
# Después: docker compose up -d --build
set -e
cd "$(dirname "$0")/.."

mkdir -p data music

# data: la base app.db tiene que pertenecer al UID 10001.
sudo chown -R 10001:10001 data

# music: basta con que el UID 10001 pueda escribir. chmod a+rwX no cambia
# el dueño (la carpeta sigue siendo del usuario del host) y alcanza para
# las descargas y los .lrc.
chmod -R a+rwX music

echo "Permisos listos: data pertenece a 10001:10001 y music es escribible por el contenedor."
