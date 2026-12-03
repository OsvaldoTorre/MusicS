# web

Frontend de MusicS en JavaScript vanilla (sin framework ni build), PWA
instalable con manifest y service worker (`sw.js`).

- `index.html`: login y reproductor.
- `app.js`: búsqueda, lista de canciones y controles del reproductor.
- `style.css`: estilos.
- `manifest.json` y `sw.js`: PWA (la shell se cachea; las llamadas a `/api/` no).
- `nginx/default.conf`: sirve los archivos y proxea `/api/` al servidor.
