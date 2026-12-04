# web-react

Frontend React de MusicS (Vite + React + TypeScript), hito 1. El frontend
activo sigue siendo el vanilla de `web/` hasta que React tenga paridad.

## Qué hay en el hito 1

- **Reales contra la API** (mismos endpoints que el vanilla, sin cambios
  en el servidor): Login (usuario/contraseña e invitado a una fiesta),
  Inicio/Biblioteca, Búsqueda (con filtros, artistas y solicitud de
  descarga si no está en la biblioteca), Reproductor completo (cola,
  aleatorio, repetición, letra sincronizada estilo Spotify con
  auto-scroll y seek por línea, botón de Karaoke) y Karaoke (letra
  sincronizada con resaltado, modo Dúo y salas de fiesta con cola e
  invitados, sondeo cada 3 s).
- **Esqueleto** (ruta y navegación, placeholder "próximamente"): Playlists,
  Favoritos e historial, Descubrir, Radio en vivo, Amigos, Wrapped, Perfil,
  Página de artista y Admin. El cliente de API para radio, salas,
  solicitudes y admin ya existe en `src/api/client.ts`.
- **PWA**: manifest y service worker versionado (`musics-react-shell-v1`,
  network-first, nunca para `/api/`). El HTML/JS se sirve con
  `no-cache` desde nginx, como en el vanilla: ningún bundle viejo queda
  pegado en caché.
- **Responsive móvil desde el día uno**: `100dvh` con respaldo `100vh`,
  nav inferior siempre visible, mini-barra oculta sin canción (con
  `no-track` el contenido deja de reservar su espacio), títulos de
  tarjetas a 2 líneas con clamp, cero desplazamiento lateral.

## Probarlo en local

```bash
cd web-react
npm install
npm run dev      # http://localhost:5173 (proxea /api/ al servidor en :3000)
```

El servidor tiene que estar corriendo (`docker compose up -d app` o
`node server/src/index.js` con la base y la música). Sin servidor, el
login no funciona: la sesión es una cookie que pone el servidor.

## Verificaciones

```bash
npm run typecheck  # tsc
npm test           # Vitest: cliente API, letras LRC, utils, LyricsBox
npm run build      # tsc + vite build -> dist/
npm run test:e2e   # Playwright a 360px y 390px contra la API stubbeada:
                   # login, home (nav visible, mini-barra oculta sin
                   # canción, títulos a 2 líneas, sin scroll lateral),
                   # reproductor (letra que cambia de línea, seek por
                   # línea) y botón Karaoke que abre el karaoke con la
                   # misma canción
```

## Docker

`docker compose up -d --build` levanta además `web-react` en
http://localhost:8082 (build multi-stage: Node compila, nginx sirve el
`dist` y proxea `/api/` al contenedor `app`). El servicio `web` sigue
sirviendo el frontend vanilla en el puerto 8080.

## Cuando React reemplace al vanilla

Cuando tenga paridad, el cambio es solo en `docker-compose.yml`: que el
servicio `web` haga `build: ./web-react` en vez de montar `./web`, y
borrar el servicio `web-react` (o dejarlo como estaba). No hay que tocar
el servidor ni el admin.
