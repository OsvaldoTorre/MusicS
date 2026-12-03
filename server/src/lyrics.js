// Búsqueda en segundo plano de letras sincronizadas (LRC) faltantes.
//
// Recorre los tracks de la base que todavía no tienen un archivo .lrc
// hermano del audio y busca la letra sincronizada en lrclib
// (https://lrclib.net, API gratuita y sin clave). Si la encuentra, la
// guarda como <mismo nombre base>.lrc junto al audio; si no, deja el
// track pendiente sin escribir nada.
//
// El trabajo corre en segundo plano con awaits secuenciales: entre
// awaits el event loop de Fastify queda libre, así que no bloquea el
// escaneo ni la reproducción. Solo puede haber una ejecución a la vez.
//
// Este módulo no importa la base de datos ni el escaneo en el nivel
// superior: ambos se resuelven de forma perezosa (o se inyectan por
// `deps`) para que se pueda probar sin cargar better-sqlite3.

import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

export const LRCLIB_BASE_URL = 'https://lrclib.net';
// Pausa entre canciones procesadas para no bombardear la API gratuita.
export const LYRICS_REQUEST_DELAY_MS = 1000;
// Tolerancia al comparar la duración del track con la del resultado.
export const DURATION_TOLERANCE_SECONDS = 5;

// Estado del trabajo en memoria (no se guarda en la base).
const job = {
  status: 'idle', // 'idle' | 'running' | 'done' | 'error'
  total: 0,
  processed: 0,
  found: 0,
  notFound: 0,
  errors: 0,
  current: null, // título del track que se está buscando, o null
  startedAt: null,
  finishedAt: null,
};

export function getLyricsJobStatus() {
  return { ...job };
}

export function isLyricsJobRunning() {
  return job.status === 'running';
}

// Restablece el estado a 'idle'. Solo para tests: en producción el
// estado se conserva para que el admin pueda ver el último resumen.
export function resetLyricsJobStatus() {
  if (job.status === 'running') return { ...job };
  Object.assign(job, {
    status: 'idle',
    total: 0,
    processed: 0,
    found: 0,
    notFound: 0,
    errors: 0,
    current: null,
    startedAt: null,
    finishedAt: null,
  });
  return { ...job };
}

// Ruta del archivo .lrc hermano de un audio (mismo nombre base).
export function lrcPathFor(audioPath) {
  const parsed = path.parse(String(audioPath || ''));
  return path.join(parsed.dir, `${parsed.name}.lrc`);
}

// true si ya existe un .lrc junto al audio (tiene que ser un archivo
// regular: una carpeta con ese nombre no cuenta como letra).
export function hasLrcFile(audioPath) {
  try {
    return fs.statSync(lrcPathFor(audioPath)).isFile();
  } catch {
    return false;
  }
}

// Elige el mejor resultado de lrclib: el primero con letra
// sincronizada cuya duración no difiera más de 5 segundos de la del
// track (si se conoce la duración). Si ningún resultado trae duración,
// se acepta el primero con letra; si ninguno está dentro de la
// tolerancia, no se elige ninguno (null).
export function pickBestResult(results, duration) {
  if (!Array.isArray(results)) return null;
  const withLyrics = results.filter(
    (r) => r && typeof r.syncedLyrics === 'string' && r.syncedLyrics.trim(),
  );
  if (withLyrics.length === 0) return null;

  const target = duration === null || duration === undefined || Number.isNaN(Number(duration))
    ? null
    : Number(duration);
  if (target === null) return withLyrics[0];

  let best = null;
  let bestDiff = Infinity;
  for (const result of withLyrics) {
    if (result.duration === null || result.duration === undefined) continue;
    const diff = Math.abs(Number(result.duration) - target);
    if (!Number.isNaN(diff) && diff <= DURATION_TOLERANCE_SECONDS && diff < bestDiff) {
      best = result;
      bestDiff = diff;
    }
  }
  if (best) return best;
  // Ninguno trae duración verificable: se acepta el primero con letra
  // que no declare duración (no se lo puede descartar por ese motivo).
  return withLyrics.find((r) => r.duration === null || r.duration === undefined) || null;
}

function buildLrclibUrl(pathname, params) {
  const url = new URL(pathname, LRCLIB_BASE_URL);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

// Devuelve el JSON de lrclib o null si la respuesta no es 2xx o no es
// JSON válido. Los errores de red (fetch rechaza) se propagan para que
// quien llama los cuente como error y no como "sin resultado".
async function fetchLrclibJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!res || !res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

// Busca la letra sincronizada de un track en lrclib. Primero el
// endpoint exacto /api/get (artista + título + álbum + duración);
// si no trae syncedLyrics, cae a /api/search y elige el mejor
// resultado con pickBestResult(). Devuelve el texto LRC o null si no
// hay letra. `fetchImpl` es inyectable para testear sin red.
export async function fetchSyncedLyrics(track, fetchImpl = globalThis.fetch) {
  const artist = typeof track?.artist === 'string' ? track.artist.trim() : '';
  const title = typeof track?.title === 'string' ? track.title.trim() : '';
  if (!artist || !title) return null;

  const album = typeof track?.album === 'string' ? track.album.trim() : '';
  const duration = track?.duration === null || track?.duration === undefined
    || Number.isNaN(Number(track.duration))
    ? null
    : Math.round(Number(track.duration));

  const exact = await fetchLrclibJson(fetchImpl, buildLrclibUrl('/api/get', {
    artist_name: artist,
    track_name: title,
    album_name: album || undefined,
    duration: duration ?? undefined,
  }));
  if (exact && typeof exact.syncedLyrics === 'string' && exact.syncedLyrics.trim()) {
    return exact.syncedLyrics;
  }

  const results = await fetchLrclibJson(fetchImpl, buildLrclibUrl('/api/search', {
    artist_name: artist,
    track_name: title,
  }));
  const best = pickBestResult(results, duration);
  return best ? best.syncedLyrics : null;
}

const sleepDefault = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Recorre los tracks sin .lrc y busca sus letras en lrclib, una por
// vez, con una pausa entre peticiones. Al terminar reescanea la
// biblioteca para que la base tome las letras nuevas. Devuelve el
// estado final. Si ya hay un trabajo corriendo, no arranca otro y
// devuelve el estado actual.
//
// deps (todo opcional, para tests y para producción):
// - db: conexión con prepare(sql).all() (por defecto, la de ./db.js)
// - fetchImpl: fetch a lrclib (por defecto, el global)
// - delayMs: pausa entre canciones (por defecto 1000 ms)
// - sleep: función de espera inyectable (por defecto, setTimeout)
// - scan: reescaneo final (por defecto, scanLibrary de ./library.js)
export async function findMissingLyrics(deps = {}) {
  if (job.status === 'running') return { ...job };

  // El estado se marca 'running' antes del primer await: dos llamadas
  // en el mismo tick ven el trabajo en curso y la segunda no arranca.
  Object.assign(job, {
    status: 'running',
    total: 0,
    processed: 0,
    found: 0,
    notFound: 0,
    errors: 0,
    current: null,
    startedAt: Date.now(),
    finishedAt: null,
  });

  const fetchImpl = deps.fetchImpl || deps.fetch || globalThis.fetch;
  const delayMs = deps.delayMs ?? LYRICS_REQUEST_DELAY_MS;
  const sleep = deps.sleep || sleepDefault;

  try {
    const db = deps.db || (await import('./db.js')).db;
    const scan = deps.scan || (await import('./library.js')).scanLibrary;

    const tracks = db.prepare(
      'SELECT id, path, title, artist, album, duration FROM tracks',
    ).all();
    const missing = tracks.filter((track) => !hasLrcFile(track.path));
    job.total = missing.length;

    for (let i = 0; i < missing.length; i += 1) {
      const track = missing[i];
      job.current = track.title || null;
      // Sin título o sin artista no se puede buscar en lrclib: queda
      // pendiente sin gastar una petición.
      const canSearch = Boolean(
        typeof track.artist === 'string' && track.artist.trim()
        && typeof track.title === 'string' && track.title.trim(),
      );
      // El archivo de audio ya no está en disco: el próximo escaneo lo
      // saca de la base; no se busca ni se escribe nada por él.
      if (!canSearch || !fs.existsSync(track.path)) {
        job.notFound += 1;
        job.processed += 1;
        continue;
      }

      let lyrics = null;
      try {
        lyrics = await fetchSyncedLyrics(track, fetchImpl);
      } catch (err) {
        console.error(`Letras LRC: error buscando "${track.title}":`, err.message);
        job.errors += 1;
        job.processed += 1;
        if (i < missing.length - 1) await sleep(delayMs);
        continue;
      }

      if (!lyrics) {
        job.notFound += 1;
      } else {
        try {
          await fsPromises.writeFile(lrcPathFor(track.path), lyrics, 'utf8');
          job.found += 1;
        } catch (err) {
          // Sin permiso de escritura (o disco de solo lectura): se
          // cuenta como error y se sigue con la siguiente canción.
          console.error(`Letras LRC: no se pudo escribir ${lrcPathFor(track.path)}:`, err.message);
          job.errors += 1;
        }
      }
      job.processed += 1;
      if (i < missing.length - 1) await sleep(delayMs);
    }

    // Reescaneo: la base toma las letras de los .lrc recién escritos
    // (el escaneo ya prefiere el .lrc hermano sobre la letra embebida).
    try {
      await scan();
    } catch (err) {
      console.error('Letras LRC: no se pudo reescanear la biblioteca:', err.message);
    }
    job.status = 'done';
  } catch (err) {
    console.error('Letras LRC: el trabajo falló:', err.message);
    job.status = 'error';
  } finally {
    job.current = null;
    job.finishedAt = Date.now();
  }
  return { ...job };
}

// Arranca el trabajo en segundo plano (sin esperar a que termine).
// Devuelve { started, status }: started es false si ya había uno
// corriendo. El trabajo se ejecuta solo; los errores quedan en el
// estado (nunca hay una promesa rechazada sin manejar).
export function startLyricsJob(deps = {}) {
  if (job.status === 'running') return { started: false, status: { ...job } };
  const promise = findMissingLyrics(deps);
  promise.catch((err) => {
    console.error('Letras LRC: error inesperado del trabajo:', err?.message || err);
  });
  return { started: true, status: { ...job } };
}
