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

## Interfaz nueva

La app web tiene 14 pantallas con el estilo oscuro de Deezer (fondo
`#121216`, acento `#A238FF`):

1. **Login** — entrada con usuario y contraseña.
2. **Inicio** — atajos, canciones recientes y recomendaciones de la biblioteca.
3. **Búsqueda** — buscar por canción, artista o álbum, con historial reciente. Si lo buscado no está en la biblioteca, se puede pedir que se busque y se descargue (con aprobación del admin, ver abajo).
4. **Playlists** — crear y gestionar listas propias.
5. **Karaoke** — letras sincronizadas (LRC) con resaltado línea por línea,
    modo Dúo y salas de fiesta con cola e invitados (ver abajo).
6. **Reproductor** — controles, cola, aleatorio, repetición, ecualizador y
    letra sincronizada estilo Spotify (tocar una línea salta a ese momento),
    con botón para pasar a Karaoke con la canción actual.
7. **Favoritos e historial** — canciones marcadas y lo último escuchado.
8. **Descubrir** — explorar la biblioteca por artista, álbum y género.
9. **Radio en vivo** — estaciones reales de todo el mundo (Radio Browser, ver abajo).
10. **Amigos** — actividad de amigos y qué están escuchando.
11. **Tu año en MusicS** — resumen anual de escucha.
12. **Perfil** — datos de la cuenta y vencimiento.
13. **Panel de admin** — usuarios, resumen y escaneo de biblioteca
    (http://localhost:8081).
14. **Página de artista** — nombre, total de canciones y lanzamientos
    agrupados en Álbumes, EP y Sencillos, con detalle por lanzamiento
    (ver abajo).

La app se comporta como una aplicación instalada: cada vista visitada
es una entrada del historial (`#/vista`), así el botón "atrás" del
sistema navega entre vistas en vez de sacar de la app; cada vista
secundaria tiene además un botón "‹ Volver" (el panel de admin tiene
"‹ Volver a MusicS"). Recargar con `#/vista` restaura esa vista. La
mini-barra del reproductor solo aparece cuando hay una canción
seleccionada; sin canción queda oculta y el contenido no reserva su
espacio.

### Qué es real y qué es local/demo

| Función | Estado |
| --- | --- |
| Biblioteca (escaneo de MP3, FLAC, Opus, OGG, M4A y AAC) | Real (servidor) |
| Streaming directo, sin transcodificar | Real (servidor) |
| Login, cuentas con vencimiento | Real (servidor) |
| Panel de administración | Real (servidor) |
| Descargar música desde YouTube o Spotify | Real (servidor, solo admin) |
| Pedir la descarga de una canción no encontrada | Real (servidor, con aprobación del admin) |
| Portadas embebidas en los archivos | Real (servidor) |
| Letras LRC embebidas | Real (servidor) |
| Buscar letras LRC faltantes en lrclib | Real (servidor) |
| Salas de karaoke (cola, turnos, invitados) | Real (servidor, solo en memoria) |
| Modo invitado | Real (servidor, token en memoria) |
| Playlists | Local (localStorage del navegador) |
| Favoritos e historial | Local (localStorage del navegador) |
| Amigos | Demo: amigos de ejemplo, sin backend social |
| Radio en vivo | Real (servidor, proxy a Radio Browser; necesita internet) |
| Selector de dispositivo | Solo informativo |
| Ecualizador | Solo visual |

## Página de artista

Se entra de dos formas: desde **Búsqueda**, tocando un artista de los
resultados (arriba de las canciones aparece una sección "Artistas"), y
tocando el **nombre del artista de una canción** en Inicio, en la
biblioteca, en cualquier lista o en el reproductor (barra inferior o
vista completa). También se llega desde los artistas relacionados de
**Descubrir**. El botón "Volver" regresa a la vista desde la que se
entró.

La página muestra el nombre del artista, el total de canciones y la
cantidad de lanzamientos, y agrupa sus canciones en tres secciones
(solo aparecen las que tienen lanzamientos): **Álbumes**, **EP** y
**Sencillos**. Cada lanzamiento es una tarjeta con la portada
(`GET /api/cover/:id` del primer track, con el mismo degradado
determinista de respaldo que el resto de la app si da 404), el nombre,
la cantidad de canciones y la duración total. Al tocar un lanzamiento
se abre su lista de canciones (título y duración): tocar una la
reproduce, y "Reproducir" reproduce el lanzamiento entero. Si hay una
sala de fiesta activa, aparece "Agregar a la cola de fiesta" y agrega
todas las canciones del lanzamiento a la cola (también para invitados;
los invitados no ven los botones de reproducir).

### Clasificación de lanzamientos

Las canciones se agrupan por álbum con los metadatos reales de
`GET /api/tracks` (sin álbum, cada canción es su propio lanzamiento de
1 canción, con su título como nombre). La clasificación es la función
pura `classifyRelease(trackCount, totalSeconds)` en `web/app.js`
(también exportada para tests en Node con `module.exports`):

| Lanzamiento | Regla |
| --- | --- |
| Sencillo | 1-2 canciones |
| EP | 3-6 canciones, o 7 o más canciones con menos de 30 minutos |
| Álbum | 7 o más canciones con 30 minutos o más |

Bordes: 2 canciones → Sencillo, 3 → EP, 6 → EP, 7 con 35 min →
Álbum, 7 con 25 min → EP, 5 con 29 o 31 min → EP (manda el conteo
3-6). El año del lanzamiento solo se muestra si el track lo trae: la
API actual no devuelve año, así que hoy no se muestra ninguno y no se
inventa.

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
> usuario. El script `scripts/fix-permissions.sh` aplica los permisos
> correctos a las dos carpetas (ver "Permisos de las carpetas data y music").
>
> Si el escaneo de biblioteca falla con el error
> `attempt to write a readonly database`, es este mismo problema: el
> contenedor no puede escribir en `./data` porque no le pertenece.
> Arreglo:
>
> ```bash
> docker compose down && sudo chown -R 10001:10001 data && docker compose up -d --build
> ```

## Permisos de las carpetas data y music

El servidor corre como UID 10001 dentro del contenedor, así que las dos
carpetas tienen que permitirle escribir:

- `./data` (la base `app.db`): tiene que pertenecerle
  (`sudo chown -R 10001:10001 data`). Sin eso, el escaneo falla con
  `attempt to write a readonly database`.
- `./music` (la biblioteca): también tiene que permitirle escribir,
  porque ahí se guardan las descargas y los archivos `.lrc` de las
  letras. Si la carpeta es del usuario del host (por ejemplo UID 1000
  con permisos 755), el contenedor no puede escribir aunque el volumen
  no esté montado `:ro`: las descargas fallan con "no se puede escribir
  en la carpeta de música". Alcanza con darle escritura a todos
  (`chmod -R a+rwX music`) o con cambiarle el dueño
  (`sudo chown -R 10001:10001 music`).

El script `scripts/fix-permissions.sh` aplica las dos cosas (chown de
`data` con sudo, chmod de `music`):

```bash
bash scripts/fix-permissions.sh
docker compose up -d --build
```

## Variables de entorno

| Variable | Descripción |
| --- | --- |
| `ADMIN_USER` | Usuario del administrador inicial (se crea solo si no existe ningún admin). |
| `ADMIN_PASSWORD` | Contraseña del administrador inicial (mínimo 8 caracteres). |
| `PORT` | Puerto de la API (por defecto `3000`). |
| `DATA_DIR` | Carpeta de la base de datos `app.db` (por defecto `./data`). |
| `MUSIC_DIR` | Carpeta con los archivos de audio (por defecto `./music`). Tiene que ser escribible para que funcione "Descargar música". |
| `COOKIE_SECURE` | `true` solo si la app se sirve por HTTPS (ver "Seguridad"). |

## Agregar música

Copiá los archivos de audio a la carpeta `MUSIC_DIR` y presioná **Escanear biblioteca**
en el panel de administración (o reiniciá el servidor: escanea al arrancar).
El escaneo agrega las canciones nuevas, actualiza sus metadatos y elimina
de la base las que ya no están en disco.

## Buscar letras sincronizadas (LRC) faltantes

Desde el panel de administración (http://localhost:8081), sección
**Letras sincronizadas (LRC)**, presioná **Buscar letras faltantes**.
El servidor recorre las canciones que todavía no tienen un archivo
`.lrc` junto al audio y busca su letra sincronizada en
[lrclib](https://lrclib.net) (API gratuita, sin clave). Si la encuentra,
la guarda como `Canción.lrc` junto al archivo de audio y la letra
aparece en el karaoke; al terminar, la biblioteca se escanea sola para
que la base tome las letras nuevas.

- **Progreso en vivo:** mientras el trabajo corre, el panel consulta su
  estado cada 2 segundos y muestra total, procesadas, encontradas, no
  encontradas, errores y la canción actual. Al terminar muestra el
  resumen.
- **Límite de velocidad:** una canción por vez, con una pausa de un
  segundo entre peticiones a lrclib, para no bombardear la API gratuita.
  El trabajo corre en segundo plano: no bloquea el escaneo ni la
  reproducción. Solo puede haber una búsqueda a la vez (un segundo
  intento responde 409).
- **Si no encuentra la letra**, la canción queda pendiente, sin cambios:
  no se escribe nada ni se borra nada. Podés volver a intentarlo más
  tarde (por ejemplo, si lrclib agrega esa letra después) o poner el
  `.lrc` a mano junto al audio y escanear la biblioteca.
- **Endpoints (solo administradores):** `POST /api/admin/lyrics/fetch`
  arranca el trabajo y `GET /api/admin/lyrics/status` devuelve el
  estado/progreso (`idle`, `running`, `done` o `error`, con contadores).

> **La letra descargada depende de la coincidencia de artista, título y
> duración.** lrclib busca por los metadatos de tus archivos: primero
> por artista + título + álbum + duración exacta, y si no hay
> coincidencia, por artista + título aceptando solo resultados cuya
> duración no difiera más de 5 segundos. Si los metadatos están mal
> (título o artista incorrectos, duración distinta), la letra que baja
> puede ser de otra canción o de otra versión. Revisá el karaoke si una
> letra no coincide con lo que suena, y corregí los metadatos del
> archivo en ese caso.

> **La carpeta de música tiene que ser escribible** para guardar los
> `.lrc` (igual que para "Descargar música": en Docker, el volumen
> `./music` no puede estar montado `:ro` y tiene que pertenecer al UID
> 10001). Si la escritura falla, esa canción se cuenta como error y el
> trabajo sigue con la siguiente.

## Salas de karaoke para fiestas (modo Fiesta)

En la vista **Karaoke** hay una sección **Fiesta** para cantar en grupo
con una sola biblioteca: un anfitrión crea la sala y los demás se unen
con el código o entran como invitados desde su celular, sin cuenta.

### Crear y unirse

- **Crear sala:** un usuario logueado pone un nombre y la app muestra el
  código (6 caracteres, ej. `ABC123`) y un link para compartir
  (`/?room=ABC123`, que prellena el código al abrir la app).
- **Unirse con código:** cualquier usuario logueado pone el código y
  entra a la sala.
- **Entrar como invitado:** sin cuenta, con código + apodo (2 a 20
  caracteres, solo letras, números, espacios, guion y guion bajo). Se
  puede entrar desde la pantalla de login ("Entrar como invitado a una
  fiesta") o desde la sección Fiesta.

### Cola y turnos

- En la sala se ven los **miembros** (con marca de anfitrión e invitado),
  la **canción actual** y la **cola en orden**, con quién pidió cada
  canción.
- Cualquier miembro (usuario o invitado) agrega canciones de la
  biblioteca a la cola con "Agregar a la cola".
- Solo el **anfitrión** puede avanzar la cola ("Siguiente canción"),
  sacar gente y cerrar la sala.
- Cuando el anfitrión avanza, la canción actual cambia para todos: cada
  dispositivo carga esa canción y el karaoke muestra su letra. La
  reproducción es **por dispositivo** (cada uno suena por su lado); no
  hay sincronización de audio exacta entre dispositivos.

### Modo invitado: límites

- El invitado **solo** puede: ver el estado de la sala, ver la lista de
  canciones, ver la letra y la portada, y agregar canciones a la cola.
- El invitado **no** puede: ver `/api/me`, crear playlists, marcar
  favoritos, descargar para escuchar sin conexión, reproducir audio en
  su dispositivo (la música suena en el equipo del anfitrión), ni usar
  el panel de admin o las descargas. En el frontend se le muestra el
  distintivo "Invitado" y esas funciones están ocultas o deshabilitadas.
- El token de invitado vive en `localStorage` (`musics.guest`) y se manda
  en el header `X-Guest-Token` (en la portada, que es una `<img>` y no
  puede mandar headers, va como `?guestToken=` en la URL). El token
  **no vale como sesión**: no pasa por `requireAuth` ni `requireAdmin`.
- La sesión de invitado **expira al cerrar la sala**: al cerrarla, el
  servidor invalida todos los tokens de invitados y el frontend limpia
  el `localStorage`. El anfitrión también puede **sacar invitados** de
  la sala (sus pedidos salen de la cola y su token deja de valer).

### Sincronización por sondeo (no WebSocket)

- No hay WebSocket: el frontend **sondea el estado de la sala cada 3
  segundos** (`GET /api/rooms/:code`) y actualiza miembros, cola y
  canción actual. Un cambio puede tardar hasta 3 segundos en verse en
  los demás dispositivos, y el audio no está sincronizado entre ellos.
- Las salas viven **solo en memoria** (`server/src/rooms.js`): si el
  servidor reinicia, las salas, las colas y los tokens de invitado se
  pierden y hay que crear la sala de nuevo. No hay persistencia en base
  de datos.
- **Endpoints:** `POST /api/rooms` (crear, con sesión),
  `POST /api/rooms/join` (unirse, con sesión),
  `POST /api/rooms/guest-join` (invitado, sin auth; devuelve
  `{ guestToken, room }`), `GET /api/rooms/:code` (estado, con sesión o
  token de invitado), `POST /api/rooms/:code/queue` (agregar a la cola),
  `POST /api/rooms/:code/next`, `POST /api/rooms/:code/kick` y
  `POST /api/rooms/:code/close` (solo anfitrión). Además, el token de
  invitado se acepta solo para lectura en `GET /api/tracks`,
  `GET /api/tracks/:id` y `GET /api/cover/:id`.

## Pedir una canción que no está en la biblioteca

Cualquier usuario logueado puede pedir una descarga desde la vista
**Búsqueda** de la app (http://localhost:8080):

1. **Buscar** la canción por texto (por ejemplo, "Artista - Título").
2. Si no hay resultados en la biblioteca y el texto tiene al menos 3
   caracteres, aparece la tarjeta **"No está en tu biblioteca"** con el
   texto buscado, el desplegable de herramienta (yt-dlp o spotdl) y el
   botón **"Buscar y descargar"**.
3. **Pedirla:** si quien pide es admin, la descarga arranca enseguida;
   si es un usuario común, la solicitud queda **pendiente** y no se
   descarga nada todavía. La vista Búsqueda muestra el estado de tus
   solicitudes: pendiente, aprobada (descargando…), lista, rechazada o
   falló.
4. **Aprobación del admin:** en el panel de administración
   (http://localhost:8081), sección **Solicitudes de descarga**, se ven
   las pendientes (quién la pidió, qué buscó, herramienta y fecha) con
   los botones **Aprobar** y **Rechazar**. Al aprobar, la descarga
   arranca en segundo plano y la respuesta no espera a que termine.
5. **Descarga:** la búsqueda es por texto, no por URL. Con **yt-dlp**,
   el servidor busca en YouTube con `ytsearch1:<búsqueda>` y descarga
   el primer resultado; con **spotdl**, le pasa el texto directo a
   `spotdl download`, que lo busca en Spotify y descarga el audio
   equivalente desde YouTube Music. En ambos casos el audio se guarda
   como **Opus a 192 kbps** en `MUSIC_DIR/Artista/Álbum/Canción.opus`
   (sin álbum, en `Singles`) y al terminar la biblioteca se escanea
   sola: la canción aparece en la app sin hacer nada más. Si la
   descarga falla, la solicitud queda como **falló**, con el error
   guardado para revisarlo.
6. **Límites:** la búsqueda tiene hasta 200 caracteres; una solicitud
   ya decidida no se puede aprobar ni rechazar de nuevo (409); cada
   usuario ve solo sus solicitudes; una sola descarga a la vez en todo
   el servidor (409 si hay otra en curso).

### ¿Por qué tiene que aprobar el admin?

Sin aprobación, cualquier usuario con cuenta podría pedir descargas sin
límite y llenar el disco del servidor, gastar ancho de banda y
descargar contenido con derechos sin que nadie lo revise. La
aprobación pone un control humano en el medio: el admin ve quién pidió
qué y decide caso por caso, y el usuario común nunca dispara una
descarga directo. Es el mismo motivo por el que la descarga por URL
(`POST /api/admin/download`) sigue siendo solo de admin.

### Endpoints

- `POST /api/download-requests` (con sesión): `{ query, tool? }`.
  Crea la solicitud; si quien pide es admin, nace aprobada y arranca
  la descarga. 400 si la búsqueda está vacía, tiene más de 200
  caracteres o la herramienta es inválida.
- `GET /api/download-requests` (con sesión): las solicitudes del
  usuario actual, más recientes primero.
- `GET /api/admin/download-requests` (solo admin): todas, pendientes
  primero.
- `POST /api/admin/download-requests/:id/approve` (solo admin): solo
  si está pendiente; la marca aprobada y arranca la descarga en
  segundo plano. 404 si no existe, 409 si ya fue decidida o si ya hay
  una descarga en curso (en ese caso sigue pendiente y se puede
  aprobar de nuevo cuando la otra termine).
- `POST /api/admin/download-requests/:id/reject` (solo admin): solo si
  está pendiente; la marca rechazada y no se descarga nada. 404 si no
  existe, 409 si ya fue decidida.
- `GET /api/admin/download/status` (solo admin) y
  `GET /api/downloads/status` (con sesión): estado del trabajo de
  descarga en curso o del último terminado (`idle` / `running` /
  `done` / `failed`, con avance, canciones guardadas y error).

## Radio en vivo (estaciones reales)

La vista **Radio en vivo** muestra estaciones reales de todo el mundo
usando la API gratuita de Radio Browser (https://www.radio-browser.info,
sin clave). Al entrar se ven las más escuchadas y una sección de México,
y se puede buscar por nombre, país y género. Tocando una estación suena
su stream en directo en el reproductor, con el badge EN VIVO.

- El audio va directo desde la URL del stream al dispositivo, sin pasar
  por el servidor y sin transcodificar. Por eso **la radio necesita
  internet en el dispositivo** donde se escucha, aunque la música de la
  biblioteca sea local.
- Es un stream en vivo: no tiene seek (no se puede adelantar ni
  retroceder), no se puede descargar para escuchar sin conexión y no
  tiene cola: cuando se corta, no avanza sola a otra estación.
- **Algunas estaciones pueden caerse**: son streams de terceros y a
  veces se caen o dejan de responder. Si una no suena, la app muestra
  un mensaje y deja probar otra.
- Los invitados de una sala de karaoke no reproducen radio en su
  dispositivo (igual que con la biblioteca: la música suena en el
  equipo del anfitrión).

### Endpoints

El servidor hace de proxy con caché en memoria de 10 minutos: el
frontend nunca llama directo a Radio Browser.

- `GET /api/radio/top?limit=` (con sesión): las estaciones más votadas.
  `limit` entre 1 y 50, por defecto 24.
- `GET /api/radio/stations?name=&country=&tag=&limit=` (con sesión):
  búsqueda por nombre, país y/o género. Al menos un filtro es
  obligatorio (400 si no viene ninguno). 502 si Radio Browser no
  responde.

## Descargar música desde YouTube o Spotify

Desde el panel de administración (http://localhost:8081), sección
**Descargar música**: pegá el link de una canción, álbum o playlist y
presioná **Descargar**. El desplegable elige la herramienta; se
auto-selecciona según el link pegado (Spotify → spotdl, YouTube →
yt-dlp), y el servidor también autodetecta si no se elige. La descarga
guarda el audio como **Opus a 192 kbps** en
`MUSIC_DIR/Artista/Álbum/Canción.opus` (si no hay álbum, usa la carpeta
`Singles`; si ya existe una carpeta de artista o álbum con otro uso de
mayúsculas o acentos, la reutiliza). Al terminar, la biblioteca se
escanea sola y las canciones aparecen en la app **sin recargar la
página**: la app consulta el estado de la descarga y refresca la lista
automáticamente.

### La descarga corre en segundo plano

`POST /api/admin/download` responde **202 de inmediato** con el trabajo
arrancado (`{ job }`) y la descarga corre detrás, sin bloquear la
respuesta: antes era síncrona y el nginx cortaba a los 60 s con 504
mientras la descarga seguía (o moría) en segundo plano. El progreso se
consulta con polling en `GET /api/admin/download/status` (admin) o
`GET /api/downloads/status` (cualquier usuario logueado): devuelve el
estado (`idle` / `running` / `done` / `failed`), el ítem actual, el
avance (`done` / `total`), las canciones guardadas (`downloaded`) y el
error claro si falla (`error`). El panel admin muestra ese progreso
cada 2 segundos; la app, cada 5 segundos, y cuando el trabajo pasa a
`done` vuelve a pedir `GET /api/tracks` para que la canción nueva
aparezca en Inicio y Búsqueda sin recargar. Si la descarga falla, no se
refresca nada y el error se ve en el panel y en "Mis solicitudes" del
usuario que la pidió. Lo mismo vale para aprobar una solicitud:
`POST /api/admin/download-requests/:id/approve` arranca la descarga en
segundo plano y responde sin esperar a que termine.

Una sola descarga a la vez: el candado se libera siempre (aunque la
descarga falle, el cliente se desconecte o el proceso hijo muera) y el
estado muestra qué descarga está en curso y desde cuándo. Si spotdl o
yt-dlp termina sin guardar ninguna canción, el trabajo queda `failed`
con el mensaje real del error (no un 504 genérico) y la solicitud
queda registrada como fallida. Las carpetas vacías de artista/álbum
que deja una descarga fallida se limpian solas. Como red de seguridad,
los nginx de web y admin tienen `proxy_read_timeout 600s`
(`proxy_send_timeout 600s`, `proxy_connect_timeout 30s`), para que un
request largo no dé 504 aunque algo siga siendo síncrono.

### Cómo se identifican artista y álbum

Una descarga de YouTube casi nunca trae artista ni álbum (yt-dlp solo
los conoce si el video trae metadatos de YouTube Music), y sin ellos
la canción aparecía solo con el nombre, sin carpeta de artista ni
letra. Antes de guardar el archivo, el servidor identifica los
metadatos en este orden:

1. **Metadatos de la descarga**: los que traiga spotdl (Spotify) o los
   que yt-dlp sí pudo extraer del video.
2. **Parseo del título**: si el título es "Artista - Título" (por
   ejemplo "Selena - Amor Prohibido (Official Video)"), se separa
   artista y título, quitando sufijos como "(Official Video)".
3. **MusicBrainz**: si sigue faltando el álbum, se busca la grabación
   por artista + título en [MusicBrainz](https://musicbrainz.org)
   (API gratuita, sin clave, 1 petición por segundo, con User-Agent
   propio de MusicS). Se prefiere el álbum homónimo o un álbum de
   estudio antes que un recopilatorio.

Con los datos identificados, el archivo se etiqueta (artista, título y
álbum) con ffmpeg —sin recodificar— y se guarda en
`MUSIC_DIR/Artista/Álbum/Canción.opus`, reutilizando las carpetas que
ya existan. Al terminar, además del escaneo, arranca sola la búsqueda
de letras: como la canción ya tiene artista y título, lrclib le puede
encontrar su `.lrc`.

Si no se identifica nada (por ejemplo, un video con título raro o sin
coincidencia en MusicBrainz), la descarga **no falla**: la canción se
guarda como antes, con el artista del canal o "Sin artista" y la
carpeta "Singles".

### De dónde sale la portada

Las descargas de YouTube llegan sin carátula embebida, así que la
canción aparecía con el placeholder. Después de identificar artista y
título, el servidor busca la portada en este orden:

1. **Deezer**: la carátula oficial del álbum (`cover_xl`) buscando por
   artista + título en la API de Deezer (gratuita, sin clave).
2. **iTunes Search**: la portada oficial a 600x600 buscando por
   artista + título (API gratuita, sin clave).
3. **Miniatura del video de YouTube**: último recurso; es un fotograma
   del video, no la carátula del álbum.

La imagen se incrusta en el `.opus` con ffmpeg, sin recodificar el
audio (como `METADATA_BLOCK_PICTURE` en el comentario Vorbis: un
flujo de vídeo no funciona en Ogg), así `GET /api/cover/:id` la
devuelve y se ve en tarjetas, reproductor y karaoke. Las descargas de
spotdl que ya traen la portada de Spotify no se tocan. Si ninguna
fuente da portada, la descarga igual funciona y la canción queda con
el placeholder.

- **yt-dlp (YouTube)**: descarga el audio del video de YouTube con
  `yt-dlp` + `ffmpeg`. Acepta links de `youtube.com`,
  `www.youtube.com`, `music.youtube.com`, `youtu.be` y sus subdominios.
- **spotdl (Spotify)**: lee los metadatos (título, artista, álbum,
  portada) del link de Spotify y descarga el audio equivalente desde
  YouTube Music con `spotdl` + `ffmpeg`. Acepta links de
  `open.spotify.com` y `spotify.com` de tipo track, álbum o playlist.
  Ojo: el audio viene de YouTube Music (hasta 128 kbps en general), no
  de Spotify: el Opus a 192 kbps es el formato de salida, no una mejora
  de calidad sobre la fuente.

Límites:

- Una sola descarga a la vez: si hay otra en curso, el servidor responde
  409 ("ya hay una descarga en curso").
- Máximo 20 canciones por playlist o álbum (las demás se ignoran).
- 10 minutos de timeout por canción.
- Solo administradores: el endpoint es `POST /api/admin/download` y
  requiere sesión de admin. Recibe `{ url, tool }` con `tool` igual a
  `'yt-dlp'` o `'spotdl'`; si no viene, se autodetecta por el host de la
  URL. Si la URL no coincide con la herramienta, responde 400.
  Responde **202** de inmediato con el trabajo arrancado; el progreso
  se consulta en `GET /api/admin/download/status`.
- Si la herramienta no está instalada en el servidor, responde 503
  (ver abajo).

> **La carpeta de música tiene que ser escribible por el usuario del
> contenedor (UID 10001).** No alcanza con que el volumen no esté
> montado `:ro`: si `./music` pertenece al usuario del host, el
> contenedor no puede escribir ahí y la descarga falla con "no se puede
> escribir en la carpeta de música". Arreglo: `bash
> scripts/fix-permissions.sh` (ver "Permisos de las carpetas data y
> music").

> **Nota legal:** descargar contenido con derechos desde YouTube o
> Spotify puede violar sus términos de servicio. Esta función es para
> contenido propio o con licencia. Respetá los derechos de los creadores.

### Si yt-dlp, spotdl o ffmpeg no están disponibles

La imagen Docker ya trae `ffmpeg`, `yt-dlp` (desde Debian bookworm) y
`spotdl` (desde PyPI) instalados. Si el endpoint responde 503
("yt-dlp/ffmpeg no disponibles" o "spotdl/ffmpeg no disponibles en el
servidor"), instalá la herramienta que falte en el servidor:

```bash
# yt-dlp / ffmpeg (Debian/Ubuntu)
sudo apt-get update && sudo apt-get install -y --no-install-recommends ffmpeg yt-dlp

# spotdl (requiere Python 3.11+ y ffmpeg)
sudo apt-get install -y python3-pip
pip install --break-system-packages spotdl
```

Ojo: el `yt-dlp` de Debian bookworm es viejo (2023.03.04) y YouTube
cambia seguido; si las descargas empiezan a fallar con errores de
extracción, actualizá yt-dlp a la versión actual desde su proyecto
(por ejemplo, con `pip install -U yt-dlp` o bajando el binario de
https://github.com/yt-dlp/yt-dlp/releases) y reiniciá el contenedor.

Ojo con spotdl: algunas descargas de YouTube necesitan un runtime de
JavaScript. Si algunas canciones fallan, instalá Deno (recomendado por
el proyecto spotDL):

```bash
spotdl --download-deno
```

o seguí la instalación oficial en https://spotdl.net. Después reiniciá
el contenedor.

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
validación al crear usuarios (400). Los tests de letras
(`test/lyrics.test.mjs`) usan un fetch falso inyectado (sin llamadas
reales a lrclib) y cubren: elección del mejor resultado por duración,
escritura del `.lrc`, canciones sin resultado que quedan pendientes,
límite de velocidad configurable, una sola ejecución a la vez y
actualización del estado/progreso. Los tests de solicitudes
(`test/requests.test.mjs`) no hacen descargas reales: prueban
`downloadByQuery` con un ejecutor falso inyectado (búsqueda
`ytsearch1:` en yt-dlp y texto directo en spotdl) y los endpoints
contra el servidor real en un puerto temporal, con un `yt-dlp` y un
`ffmpeg` falsos en el PATH. Cubren: crear como usuario común queda
pending y no descarga, como admin se aprueba y descarga, aprobar una
pendiente ejecuta la descarga, rechazar no descarga, aprobar dos veces
da 409, query vacía o tool inválido da 400, un usuario común no ve las
solicitudes de otros, y aprobar/rechazar una solicitud inexistente da
404. Los tests de salas
(`test/rooms.test.mjs`) son unitarios del módulo `server/src/rooms.js`
(sin red ni base de datos) y cubren: crear sala, unirse, entrar como
invitado (apodo válido e inválido), agregar a la cola en orden con
quién la pidió, avanzar la cola, sacar a un invitado (se invalida su
token y sus pedidos salen de la cola), cerrar la sala e invalidar los
tokens, y que un invitado o un usuario que no es anfitrión no puedan
avanzar la cola, sacar gente ni cerrar.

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
