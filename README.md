# MusicS

Reproductor de música autohospedado (estilo Deezer), con cuentas con
vencimiento, biblioteca de MP3, FLAC, Opus, OGG, M4A y AAC, y streaming
directo (sin transcodificar).

- App de música: puerto 8080
- Panel de administración: puerto 8081
- API: puerto 3000

La app escanea los archivos de audio de una carpeta, los sirve por
streaming con login y permite crear cuentas con fecha de vencimiento desde
el panel de administración. Formatos soportados: MP3, FLAC, Opus, OGG
Vorbis, M4A y AAC, siempre en streaming directo, sin transcodificar.

## Requisitos

- Docker y Docker Compose (recomendado), o Node.js 22+ para correr el
  servidor directamente.
- Una carpeta con archivos de audio (MP3, FLAC, Opus, OGG, M4A o AAC).

## Instalación (Docker)

```bash
cp .env.example .env
# Editá .env: poné ADMIN_USER y una ADMIN_PASSWORD larga y única.
mkdir -p music data
# Copiá tus archivos de audio a ./music
docker compose up -d --build
```

Abrí http://localhost:8080 y entrá con el usuario administrador del `.env`.
El panel de administración está en http://localhost:8081.

> El contenedor del servidor corre como usuario sin privilegios (UID 10001).
> Si `./data` o `./music` ya existen con otro dueño, dales permiso a ese
> usuario, por ejemplo: `sudo chown -R 10001:10001 data music`.

## Variables de entorno

| Variable | Descripción |
| --- | --- |
| `ADMIN_USER` | Usuario del administrador inicial (se crea solo si no existe ningún admin). |
| `ADMIN_PASSWORD` | Contraseña del administrador inicial (mínimo 8 caracteres). |
| `PORT` | Puerto de la API (por defecto `3000`). |
| `DATA_DIR` | Carpeta de la base de datos `app.db` (por defecto `./data`). |
| `MUSIC_DIR` | Carpeta con los archivos de audio, montada de solo lectura (por defecto `./music`). |
| `COOKIE_SECURE` | `true` solo si la app se sirve por HTTPS (ver "Seguridad"). |

## Agregar música

Copiá los archivos de audio a la carpeta `MUSIC_DIR` y presioná **Escanear biblioteca**
en el panel de administración (o reiniciá el servidor: escanea al arrancar).
El escaneo agrega las canciones nuevas, actualiza sus metadatos y elimina
de la base las que ya no están en disco.

## Primer administrador

Al arrancar, si no existe ningún administrador, el servidor crea uno con
`ADMIN_USER` y `ADMIN_PASSWORD` del `.env`. Después de crear el primer
admin, cambiá la contraseña desde el panel o borrá esas variables del
entorno: ya no se usan.

## Seguridad

- **No expongas MusicS a internet sin HTTPS.** Por defecto todo va por
  HTTP (puertos 80/8080/8081) y la cookie de sesión no lleva `secure`.
  Usalo solo en tu red local, o poné un reverse proxy con TLS por delante
  (los `nginx/default.conf` de `web/` y `admin/` traen un bloque HTTPS
  comentado listo para activar con un certificado válido) y poné
  `COOKIE_SECURE=true` en el `.env`.
- La cookie de sesión es `httpOnly` y dura 30 días; las sesiones también
  vencen en el servidor a los 30 días y se limpian cada hora.
- El login está limitado a 5 intentos por IP cada 15 minutos.
- Las contraseñas se guardan con bcrypt. Nunca commitees el `.env` ni
  contraseñas en el repo: `ADMIN_PASSWORD` se pasa solo por variable de
  entorno (verificado: en `docker-compose.yml` ya es `${ADMIN_PASSWORD}`).

## Desarrollo local (sin Docker)

```bash
cd server
npm install
ADMIN_USER=admin ADMIN_PASSWORD=una-clave-larga PORT=3000 DATA_DIR=../data MUSIC_DIR=../music npm start
```

## Tests

```bash
cd server
npm test
```

Los tests levantan el servidor en un puerto temporal, con base de datos y
carpeta de música temporales, y cubren: salud del servidor, acceso sin
sesión (401), login correcto e incorrecto, usuario vencido (403) y
validación al crear usuarios (400).

## Respaldo

La base de datos con usuarios y biblioteca es `data/app.db` (modo WAL).
Respaldo manual:

```bash
bash scripts/backup.sh
```

Guarda una copia consistente en `backups/app-YYYYMMDD-HHMMSS.db` (usa
`VACUUM INTO`, así no hace falta parar el servidor). Para hacerlo
periódico, agregá un cron, por ejemplo todos los días a las 3 AM:

```cron
0 3 * * * cd /ruta/a/MusicS && bash scripts/backup.sh
```

Guardá los respaldos fuera del servidor. Para restaurar: pará la app,
reemplazá `data/app.db` por el respaldo y arrancá de nuevo.

## Actualizar en el servidor

```bash
bash deploy.sh
```

Hace `git pull`, reconstruye las imágenes y levanta los contenedores.
Falla si no existe el `.env`.
