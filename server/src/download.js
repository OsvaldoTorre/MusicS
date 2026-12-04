// Descarga de música desde YouTube con yt-dlp + ffmpeg y desde Spotify
// con spotdl + ffmpeg.
//
// Solo el administrador puede usarla (la ruta la protege requireAdmin).
// Todo se ejecuta con execFile SIN shell: la URL nunca se concatena en
// un comando, siempre va como argumento. Los archivos quedan en
// MUSIC_DIR/Artista/Álbum como Opus a 192 kbps y después se escanea la
// biblioteca para que aparezcan en MusicS. Antes de guardar, los
// metadatos se enriquecen (ver server/src/enrich.js): parseo
// "Artista - Título" y álbum por MusicBrainz, y el archivo se etiqueta
// con ffmpeg; la portada se busca en Deezer/iTunes o se usa la
// miniatura del video (ver server/src/cover.js) y se incrusta en el
// .opus; al terminar se arranca la búsqueda de letras para que las
// canciones nuevas entren en el flujo de letras (lrclib).
//
// Limitaciones:
// - Una sola descarga a la vez (segundo intento -> 409): el candado de
//   este módulo lo protege cuando se llama directo, y el trabajo en
//   segundo plano de server/src/jobs.js lo protege en el HTTP (ahí el
//   POST responde 202 de inmediato y el estado se consulta por polling).
// - Máximo 20 ítems por playlist.
// - 10 minutos de timeout por ítem.
// - yt-dlp de Debian bookworm es viejo (2023.03.04): si YouTube cambia
//   algo y la descarga falla, hay que actualizar yt-dlp (ver README).
// - spotdl no tiene una opción para limitar la cantidad de ítems de una
//   playlist: la lista de canciones se resuelve con `spotdl save` y se
//   descargan como máximo los primeros 20, uno por invocación de spotdl
//   (eso también da el timeout de 10 minutos por ítem).
// - spotdl descarga el audio desde YouTube Music, no desde Spotify: la
//   URL de Spotify solo aporta los metadatos. Sin Deno, algunas
//   descargas pueden fallar (ver README).
// - La carpeta de música tiene que ser escribible por el usuario del
//   contenedor (UID 10001): si pertenece a otro usuario o no tiene
//   permiso de escritura, la descarga falla con EACCES (ver README,
//   "Permisos de las carpetas data y music").

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { enrichItem, tagOpusFile } from './enrich.js';
import { findCover, embedCover } from './cover.js';

// scanLibrary se importa de forma perezosa (solo cuando hace falta y no
// se inyectó otro en deps): así este módulo se puede probar sin cargar
// better-sqlite3, que es un módulo nativo.

export const MAX_PLAYLIST_ITEMS = 20;
export const ITEM_TIMEOUT_MS = 10 * 60 * 1000;

const MUSIC_DIR = () => process.env.MUSIC_DIR || '/music';

function fail(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Hosts de YouTube aceptados (y sus subdominios).
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'music.youtube.com', 'youtu.be'];

export function validateYouTubeUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return YOUTUBE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

// Hosts de Spotify aceptados (y sus subdominios). Solo track, álbum o
// playlist: los links de artista o de usuario no se aceptan.
const SPOTIFY_HOSTS = ['spotify.com', 'open.spotify.com'];
const SPOTIFY_PATHS = ['track', 'album', 'playlist'];

export function validateSpotifyUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (!SPOTIFY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return false;
  const first = parsed.pathname.split('/').filter(Boolean)[0];
  return SPOTIFY_PATHS.includes(first);
}

// Quita caracteres que no pueden ir en un nombre de archivo (Windows y
// Unix), caracteres de control y '%' (yt-dlp lo interpreta en la plantilla
// de salida). Recorta espacios y puntos finales, limita a 100 caracteres.
export function sanitizeName(name) {
  const clean = String(name || '')
    .replace(/[\\/:*?"<>|%\x00-\x1f\x7f]/g, '')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 100)
    .trim();
  return clean || 'Sin título';
}

// Normaliza para comparar nombres sin importar mayúsculas ni acentos.
function foldName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Reutiliza una subcarpeta existente de parentDir si su nombre coincide
// con `name` sin distinguir mayúsculas/minúsculas ni acentos
// ("Beyoncé" reutiliza "BEYONCE"). Si no existe, devuelve parentDir/name.
export async function findExistingDir(parentDir, name) {
  try {
    const entries = await fs.readdir(parentDir, { withFileTypes: true });
    const wanted = foldName(name);
    for (const entry of entries) {
      if (entry.isDirectory() && foldName(entry.name) === wanted) {
        return path.join(parentDir, entry.name);
      }
    }
  } catch {
    // Carpeta padre inexistente o ilegible: se crea después con el nombre dado.
  }
  return path.join(parentDir, name);
}

// Mueve un archivo, incluso entre filesystems distintos: `fs.rename`
// falla con EXDEV cuando el origen y el destino están en dispositivos
// distintos (el staging de spotdl está en /tmp y /music es un volumen
// montado en otro filesystem), así que en ese caso se copia el archivo
// y se borra el original. Cualquier otro error se propaga tal cual.
// Exportada para probarla.
export async function moveFile(src, dest) {
  try {
    await fs.rename(src, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(src, dest);
    await fs.unlink(src);
  }
}

// Borra un directorio solo si quedó vacío (nunca borra con contenido):
// es lo que deja limpia la biblioteca cuando una descarga falla después
// de crear la carpeta de artista/álbum. Exportada para probarla.
export async function removeDirIfEmpty(dir) {
  try {
    await fs.rmdir(dir);
    return true;
  } catch {
    return false;
  }
}

function runExecFile(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: ITEM_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024, ...options }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function isToolMissing(err) {
  return err && (err.code === 'ENOENT' || /not found/i.test(err.message || ''));
}

// Una sola descarga a la vez.
let busy = false;
export function isDownloadBusy() {
  return busy;
}

async function checkTools(run, tools, missingMessage) {
  for (const [cmd, args] of tools) {
    try {
      await run(cmd, args, { timeout: 30 * 1000 });
    } catch {
      throw fail(503, missingMessage);
    }
  }
}

function parseJsonLine(stdout, what) {
  const line = String(stdout || '').trim().split('\n').find((l) => l.trim().startsWith('{'));
  if (!line) throw fail(502, `no se pudieron leer los metadatos de ${what}`);
  try {
    return JSON.parse(line);
  } catch {
    throw fail(502, `no se pudieron leer los metadatos de ${what}`);
  }
}

function isPlaylistUrl(url) {
  try {
    return new URL(url).searchParams.has('list');
  } catch {
    return false;
  }
}

// Arranca en segundo plano la búsqueda de letras faltantes para que
// las canciones recién descargadas entren en el flujo de letras
// (lrclib): ya vienen con artista y título identificados, así que la
// búsqueda las puede encontrar. Nunca rompe la descarga: si no se
// puede arrancar, solo se registra. `deps.startLyricsJob` permite
// inyectar un doble en tests; en producción se importa lyrics.js.
async function triggerLyricsJob(deps) {
  try {
    const start = deps.startLyricsJob || (await import('./lyrics.js')).startLyricsJob;
    start();
  } catch (err) {
    console.error('Letras LRC: no se pudo arrancar la búsqueda tras la descarga:', err.message);
  }
}

// Devuelve la lista de ítems a descargar: { title, artist, album, url }.
async function resolveItems(url, run, ytDlp) {
  if (!isPlaylistUrl(url)) {
    let meta;
    try {
      const { stdout } = await run(ytDlp, ['--dump-json', '--no-playlist', url]);
      meta = parseJsonLine(stdout, 'la canción');
    } catch (err) {
      if (err.statusCode) throw err;
      throw fail(502, `no se pudo leer la canción: ${shortError(err)}`);
    }
    // `artist`/`album` de yt-dlp solo existen si el video trae
    // metadatos de YouTube Music; si no, el artista es el canal y el
    // álbum queda en null. `artistFromChannel` le dice al
    // enriquecimiento que ese artista no es un metadato real y que
    // puede reemplazarlo parseando "Artista - Título". `thumbnail` es
    // la miniatura del video: último recurso para la portada si
    // Deezer/iTunes no devuelven la carátula oficial (ver cover.js).
    return [{
      title: meta.title || meta.id || 'Sin título',
      artist: meta.artist || meta.uploader || meta.channel || null,
      artistFromChannel: !meta.artist,
      album: meta.album || null,
      thumbnail: typeof meta.thumbnail === 'string' ? meta.thumbnail : null,
      url,
    }];
  }

  let data;
  try {
    const { stdout } = await run(ytDlp, ['--flat-playlist', '-J', url]);
    data = parseJsonLine(stdout, 'la playlist');
  } catch (err) {
    if (err.statusCode) throw err;
    throw fail(502, `no se pudo leer la playlist: ${shortError(err)}`);
  }
  const entries = (Array.isArray(data.entries) ? data.entries : []).filter(Boolean);
  if (entries.length === 0) throw fail(400, 'la playlist está vacía o no se pudo leer');
  const album = data.title || null;
  return entries.slice(0, MAX_PLAYLIST_ITEMS).map((entry) => ({
    title: entry.title || entry.id || 'Sin título',
    artist: entry.uploader || entry.channel || data.uploader || data.channel || null,
    artistFromChannel: true,
    album,
    thumbnail: typeof entry.thumbnail === 'string' ? entry.thumbnail : null,
    url: entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : (entry.url || url),
  }));
}

function shortError(err) {
  const text = String(err.stderr || err.message || '').trim().split('\n').pop() || '';
  return text.slice(0, 200);
}

async function uniqueOutPath(dir, baseName) {
  let candidate = path.join(dir, baseName);
  let n = 2;
  while (true) {
    try {
      await fs.access(`${candidate}.opus`);
      candidate = path.join(dir, `${baseName} (${n})`);
      n += 1;
    } catch {
      return candidate;
    }
  }
}

async function downloadItem(item, musicDir, run, ytDlp, ffmpeg = 'ffmpeg', cover = null) {
  // Defensa: sin una URL válida de YouTube, yt-dlp recibiría el texto
  // "undefined" y fallaría con un error críptico (`'undefined' is not
  // a valid URL`). Mejor fallar acá con un mensaje claro, antes de
  // crear carpetas o llamar a yt-dlp.
  if (!item || typeof item.url !== 'string' || !validateYouTubeUrl(item.url)) {
    throw fail(502, `no se encontró la canción "${item?.title || 'sin título'}" en YouTube`);
  }
  const artistDir = await findExistingDir(musicDir, sanitizeName(item.artist || 'Sin artista'));
  const albumDir = await findExistingDir(artistDir, sanitizeName(item.album || 'Singles'));
  try {
    await fs.mkdir(albumDir, { recursive: true });
  } catch (err) {
    // El mkdir recursivo puede haber creado la carpeta de artista antes
    // de fallar en la de álbum: no dejarla vacía.
    await removeDirIfEmpty(albumDir);
    await removeDirIfEmpty(artistDir);
    if (err.code === 'EACCES' || err.code === 'EROFS') {
      throw fail(500, 'no se puede escribir en la carpeta de música: revisá los permisos de la carpeta music (el usuario del contenedor, UID 10001, tiene que poder escribir ahí; ver README, “Permisos de las carpetas data y music”)');
    }
    throw err;
  }

  // Sin extensión: yt-dlp agrega .opus al convertir. El nombre ya está
  // sanitizado, así que no puede escapar de albumDir ni inyectar nada.
  const outPath = await uniqueOutPath(albumDir, sanitizeName(item.title));
  try {
    await run(ytDlp, [
      '-x', '--audio-format', 'opus', '--audio-quality', '192K',
      '--no-playlist', '-o', outPath, item.url,
    ]);
    const file = `${outPath}.opus`;
    try {
      await fs.access(file);
    } catch {
      throw fail(502, `yt-dlp terminó pero no generó el archivo de "${item.title}"`);
    }
    // yt-dlp no embebe metadatos en el audio: sin esto, el escaneo solo
    // vería el nombre del archivo. Se etiquetan artista/título/álbum
    // (identificados por el enriquecimiento) con ffmpeg, sin recodificar.
    // Si el etiquetado falla, la descarga igual sirve: solo se pierde la
    // info (tagOpusFile nunca lanza).
    await tagOpusFile(file, { title: item.title, artist: item.artist, album: item.album }, run, ffmpeg);
    // La portada (Deezer/iTunes o la miniatura del video) se incrusta
    // después del etiquetado, que limpia los metadatos: así no se
    // pierde. Sin portada, la canción queda con el placeholder.
    // (embedCover nunca lanza.)
    if (cover) await embedCover(file, cover, run, ffmpeg);
  } catch (err) {
    // Si la descarga falla, no quedan carpetas vacías de artista/álbum:
    // solo se borran si quedaron vacías (con canciones no se tocan).
    await removeDirIfEmpty(albumDir);
    await removeDirIfEmpty(artistDir);
    if (err.statusCode) throw err;
    if (err.killed || /timed out/i.test(err.message || '')) {
      throw fail(504, `la descarga de "${item.title}" tardó más de 10 minutos`);
    }
    throw fail(502, `falló la descarga de "${item.title}": ${shortError(err)}`);
  }
  const file = `${outPath}.opus`;
  return path.relative(musicDir, file).split(path.sep).join('/');
}

export async function downloadYouTube(url, deps = {}) {
  if (!validateYouTubeUrl(url)) throw fail(400, 'URL de YouTube inválida');
  return downloadYouTubeItems((run, ytDlp) => resolveItems(url, run, ytDlp), deps);
}

// Núcleo compartido de las descargas de YouTube: resuelve los ítems con
// `resolveItemsFn(run, ytDlp)`, los descarga uno por uno como Opus 192 y
// escanea la biblioteca. Lo usan downloadYouTube (desde una URL) y
// downloadByQuery (desde una búsqueda por texto).
async function downloadYouTubeItems(resolveItemsFn, deps = {}) {
  if (busy) throw fail(409, 'ya hay una descarga en curso');
  busy = true;

  const musicDir = deps.musicDir || MUSIC_DIR();
  const run = deps.run || runExecFile;
  // Import perezoso: en producción escanea la biblioteca real; en tests
  // se inyecta `scan` y nunca se carga better-sqlite3.
  const scan = deps.scan || (await import('./library.js')).scanLibrary;
  const ytDlp = deps.ytDlp || 'yt-dlp';
  const ffmpeg = deps.ffmpeg || 'ffmpeg';
  // Avance para el trabajo en segundo plano (ver server/src/jobs.js):
  // total al resolver los ítems, done + ítem actual tras cada descarga.
  // Nunca rompe la descarga si el callback falla.
  const report = (p) => {
    try { deps.onProgress?.(p); } catch { /* el progreso no puede fallar la descarga */ }
  };

  try {
    await checkTools(run, [[ytDlp, ['--version']], [ffmpeg, ['-version']]], 'yt-dlp/ffmpeg no disponibles en el servidor');
    const items = await resolveItemsFn(run, ytDlp);
    report({ total: items.length, done: 0, current: null });
    // Enriquecimiento de metadatos (ver server/src/enrich.js): parseo
    // "Artista - Título" y álbum por MusicBrainz, antes de decidir las
    // carpetas. Nunca falla la descarga: si no se identifica nada, el
    // ítem queda como lo resolvió yt-dlp.
    const fetchImpl = deps.fetchImpl || deps.fetch || globalThis.fetch;
    const enriched = [];
    for (const item of items) {
      const done = await enrichItem(item, {
        fetchImpl,
        sleep: deps.sleep,
      });
      // `enrichItem` solo devuelve título/artista/álbum: el resto del
      // ítem (sobre todo `url` y `thumbnail`) se conserva del original.
      // Sin esto, downloadItem recibía `url` indefinida y yt-dlp
      // fallaba con `'undefined' is not a valid URL`.
      // Portada (ver server/src/cover.js): Deezer, iTunes o la
      // miniatura del video. Nunca falla la descarga: si no hay
      // portada, el ítem queda sin ella (placeholder).
      const cover = await findCover({
        artist: done.artist,
        title: done.title,
        album: done.album,
        thumbnailUrl: item.thumbnail || null,
      }, { fetchImpl });
      enriched.push({ ...item, ...done, cover });
    }
    const downloaded = [];
    for (const item of enriched) {
      const rel = await downloadItem(item, musicDir, run, ytDlp, ffmpeg, item.cover || null);
      downloaded.push(rel);
      report({ total: enriched.length, done: downloaded.length, current: item.title, downloaded: rel });
    }
    const tracks = await scan();
    // Las canciones nuevas ya tienen artista y título: arrancar la
    // búsqueda de letras para que lrclib les encuentre su .lrc.
    await triggerLyricsJob(deps);
    return { downloaded, tracks };
  } finally {
    busy = false;
  }
}

// Resuelve el primer resultado de una búsqueda de YouTube por texto
// (`ytsearch1:<query>`) como un ítem descargable { title, artist, album,
// url }: yt-dlp busca y devuelve los metadatos del mejor resultado.
async function resolveSearchItem(query, run, ytDlp) {
  let meta;
  try {
    const { stdout } = await run(ytDlp, ['--dump-json', '--no-playlist', `ytsearch1:${query}`]);
    meta = parseJsonLine(stdout, 'la búsqueda');
  } catch (err) {
    if (err.statusCode) throw err;
    throw fail(502, `no se pudo buscar en YouTube: ${shortError(err)}`);
  }
  const url = meta.webpage_url || meta.url
    || (meta.id ? `https://www.youtube.com/watch?v=${meta.id}` : null);
  // Sin una URL válida no hay nada que descargar: fallar acá con un
  // mensaje claro, en vez de pasarle "undefined" a yt-dlp (que
  // respondería con el críptico `'undefined' is not a valid URL`).
  if (!url || !validateYouTubeUrl(url)) {
    throw fail(502, `no se encontró "${query}" en YouTube`);
  }
  return [{
    title: meta.title || meta.id || 'Sin título',
    artist: meta.artist || meta.uploader || meta.channel || null,
    artistFromChannel: !meta.artist,
    album: meta.album || null,
    thumbnail: typeof meta.thumbnail === 'string' ? meta.thumbnail : null,
    url,
  }];
}

// ---- Descarga desde Spotify con spotdl ----

// Resuelve la lista de canciones de un link de Spotify con
// `spotdl save <url> --save-file -` (imprime el JSON con las canciones
// a stdout) y devuelve como máximo los primeros MAX_PLAYLIST_ITEMS
// como { title, url }. spotdl no tiene una opción de límite, por eso
// se resuelve la lista antes de descargar.
async function resolveSpotifyItems(url, run, spotdl) {
  let data;
  try {
    const { stdout } = await run(spotdl, ['save', url, '--save-file', '-']);
    data = parseJsonArray(stdout, 'el link de Spotify');
  } catch (err) {
    if (err.statusCode) throw err;
    throw fail(502, `no se pudo leer el link de Spotify: ${shortError(err)}`);
  }
  const songs = (Array.isArray(data) ? data : [])
    .filter((song) => song && typeof song.url === 'string');
  if (songs.length === 0) {
    throw fail(400, 'el link de Spotify está vacío o no se pudo leer');
  }
  return songs.slice(0, MAX_PLAYLIST_ITEMS).map((song) => ({
    title: song.name || 'Sin título',
    url: song.url,
  }));
}

// Extrae el primer array JSON de la salida (spotdl puede mezclar
// mensajes de log en stdout junto con el JSON de `save`).
function parseJsonArray(stdout, what) {
  const text = String(stdout || '');
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end <= start) {
    throw fail(502, `no se pudieron leer los metadatos de ${what}`);
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw fail(502, `no se pudieron leer los metadatos de ${what}`);
  }
}

// Descarga una canción de Spotify a un staging, como Opus a 192 kbps.
// La plantilla usa los metadatos de Spotify, así que el staging queda
// como Artista/Álbum/Canción.opus; después cada archivo se reubica según
// sus metadatos reales (ver moveStagedFile). La plantilla NO lleva la
// extensión: spotdl (vía yt-dlp) agrega `.opus` al descargar, así que
// con `{title}.opus` el archivo quedaba `Canción.opus.opus`.
async function downloadSpotifyTrack(trackUrl, stagingDir, run, spotdl) {
  const output = path.join(stagingDir, '{artist}', '{album}', '{title}');
  try {
    await run(spotdl, [
      'download', trackUrl,
      '--format', 'opus', '--bitrate', '192k',
      '--output', output,
    ]);
  } catch (err) {
    if (err.killed || /timed out/i.test(err.message || '')) {
      throw fail(504, 'la descarga con spotdl tardó más de 10 minutos');
    }
    if (isToolMissing(err)) {
      throw fail(503, 'spotdl/ffmpeg no disponibles en el servidor');
    }
    throw fail(502, `falló la descarga con spotdl: ${shortError(err)}`);
  }
}

// Todos los .opus bajo un directorio, recursivamente.
async function collectOpusFiles(dir) {
  const found = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await collectOpusFiles(full)));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.opus')) found.push(full);
  }
  return found.sort();
}

// Mueve un .opus del staging a su destino final en la biblioteca,
// según sus metadatos reales (artista, álbum, título). Si los metadatos
// no se pueden leer, usa las carpetas que spotdl creó en el staging
// (Artista/Álbum/Canción.opus). Y si no hay metadatos de ningún tipo,
// intenta identificar la canción por el nombre del archivo (parseo
// "Artista - Título" + MusicBrainz, ver server/src/enrich.js) y la
// etiqueta antes de moverla. Sin álbum usa "Singles". Devuelve la
// ruta relativa a musicDir, como downloadItem.
async function moveStagedFile(stagedPath, stagingDir, musicDir, parseFile, enrichDeps = {}) {
  const rel = path.relative(stagingDir, stagedPath);
  const parts = rel.split(path.sep);
  let common = null;
  try {
    const meta = await parseFile(stagedPath);
    common = meta?.common || null;
  } catch {
    common = null; // Sin metadatos legibles: se usan las carpetas del staging.
  }
  const fromStaging = common === null && parts.length >= 3;
  let artist = common?.artist || common?.albumartist || (fromStaging ? parts[0] : null);
  let album = common?.album || (fromStaging ? parts[1] : null);
  let title = common?.title || path.basename(stagedPath, '.opus');

  // Sin artista ni álbum de ningún lado: identificar por el nombre
  // del archivo antes de ubicarlo (si no se identifica nada, queda
  // como antes: "Sin artista"/"Singles").
  let enriched = null;
  if (!artist && !album) {
    enriched = await enrichItem({ title, artist, album }, enrichDeps);
    artist = enriched.artist;
    album = enriched.album;
    title = enriched.title;
  }

  const artistDir = await findExistingDir(musicDir, sanitizeName(artist || 'Sin artista'));
  const albumDir = await findExistingDir(artistDir, sanitizeName(album || 'Singles'));
  try {
    await fs.mkdir(albumDir, { recursive: true });
  } catch (err) {
    // El mkdir recursivo puede haber creado la carpeta de artista antes
    // de fallar en la de álbum: no dejarla vacía.
    await removeDirIfEmpty(albumDir);
    await removeDirIfEmpty(artistDir);
    if (err.code === 'EACCES' || err.code === 'EROFS') {
      throw fail(500, 'no se puede escribir en la carpeta de música: revisá los permisos de la carpeta music (el usuario del contenedor, UID 10001, tiene que poder escribir ahí; ver README, “Permisos de las carpetas data y music”)');
    }
    throw err;
  }

  const outPath = await uniqueOutPath(albumDir, sanitizeName(title));
  const file = `${outPath}.opus`;
  try {
    // Si el enriquecimiento identificó algo, etiquetar el archivo antes
    // de moverlo para que el escaneo lo lea con artista y álbum.
    if (enriched && (enriched.artist || enriched.album) && enrichDeps.run) {
      await tagOpusFile(stagedPath, { title, artist, album }, enrichDeps.run, enrichDeps.ffmpeg || 'ffmpeg');
    }
    // Portada (ver server/src/cover.js): solo si se pudo leer los
    // metadatos y el archivo NO trae portada embebida (spotdl suele
    // traer la de Spotify; no se sobreescribe). Si no se pudieron leer
    // los metadatos no se busca portada: no se sabe si ya hay una.
    // (findCover/embedCover nunca lanzan.)
    const hasPicture = Array.isArray(common?.picture) && common.picture.length > 0;
    if (common !== null && !hasPicture && enrichDeps.run) {
      const cover = await findCover({ artist, title, album, thumbnailUrl: null }, {
        fetchImpl: enrichDeps.fetchImpl || globalThis.fetch,
      });
      if (cover) await embedCover(stagedPath, cover, enrichDeps.run, enrichDeps.ffmpeg || 'ffmpeg');
    }
    // El staging está en /tmp y la biblioteca en /music (un volumen
    // montado en otro filesystem): `fs.rename` fallaría con EXDEV, así
    // que se mueve con moveFile (copia + borrado si hace falta).
    await moveFile(stagedPath, file);
  } catch (err) {
    // Si mover el archivo falla, no quedan carpetas vacías de
    // artista/álbum: solo se borran si quedaron vacías.
    await removeDirIfEmpty(albumDir);
    await removeDirIfEmpty(artistDir);
    throw err;
  }
  return path.relative(musicDir, file).split(path.sep).join('/');
}

export async function downloadSpotify(url, deps = {}) {
  if (!validateSpotifyUrl(url)) throw fail(400, 'URL de Spotify inválida');
  return downloadSpotifyItems((run, spotdl) => resolveSpotifyItems(url, run, spotdl), deps);
}

// Núcleo compartido de las descargas con spotdl: resuelve los ítems con
// `resolveItemsFn(run, spotdl)` — cada ítem es { title, url } y `url`
// puede ser un link de Spotify o un texto de búsqueda, porque
// `spotdl download` acepta ambas cosas —, los descarga uno por uno a
// un staging como Opus 192, los reubica según sus metadatos reales y
// escanea la biblioteca. Lo usan downloadSpotify (desde un link) y
// downloadByQuery (desde una búsqueda por texto).
async function downloadSpotifyItems(resolveItemsFn, deps = {}) {
  if (busy) throw fail(409, 'ya hay una descarga en curso');
  busy = true;

  const musicDir = deps.musicDir || MUSIC_DIR();
  const run = deps.run || runExecFile;
  const spotdl = deps.spotdl || 'spotdl';
  const ffmpeg = deps.ffmpeg || 'ffmpeg';
  // Avance para el trabajo en segundo plano (ver server/src/jobs.js).
  const report = (p) => {
    try { deps.onProgress?.(p); } catch { /* el progreso no puede fallar la descarga */ }
  };

  let staging = null;
  try {
    // Imports perezosos: en producción escanean la biblioteca real y
    // leen metadatos; en tests se inyectan `scan` y `parseFile` y nunca
    // se cargan better-sqlite3 ni music-metadata.
    const scan = deps.scan || (await import('./library.js')).scanLibrary;
    const parseFile = deps.parseFile || (await import('music-metadata')).parseFile;
    staging = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-spotdl-'));
    await checkTools(run, [[spotdl, ['--version']], [ffmpeg, ['-version']]], 'spotdl/ffmpeg no disponibles en el servidor');
    const items = await resolveItemsFn(run, spotdl);
    report({ total: items.length, done: 0, current: null });
    const downloaded = [];
    const moved = new Set();
    for (const item of items) {
      await downloadSpotifyTrack(item.url, staging, run, spotdl);
      // spotdl sanitiza los nombres a su manera: en vez de adivinar el
      // nombre del archivo, se mueven todos los .opus nuevos del staging.
      // Así, si una canción falla a mitad de la playlist, las anteriores
      // ya quedaron en la biblioteca (igual que el flujo de yt-dlp).
      let movedHere = 0;
      for (const staged of await collectOpusFiles(staging)) {
        if (moved.has(staged)) continue;
        moved.add(staged);
        const rel = await moveStagedFile(staged, staging, musicDir, parseFile, {
          fetchImpl: deps.fetchImpl || deps.fetch || globalThis.fetch,
          sleep: deps.sleep,
          run,
          ffmpeg,
        });
        downloaded.push(rel);
        movedHere += 1;
        report({ total: items.length, done: downloaded.length, current: item.title, downloaded: rel });
      }
      // Si spotdl terminó sin dejar ningún archivo nuevo para este ítem,
      // el avance igual refleja que el ítem se procesó (el trabajo
      // queda 'failed' al final si no se guardó nada, ver jobs.js).
      if (movedHere === 0) {
        report({ total: items.length, done: downloaded.length, current: item.title });
      }
    }
    const tracks = await scan();
    // Igual que en el flujo de yt-dlp: que las canciones nuevas entren
    // en la búsqueda de letras.
    await triggerLyricsJob(deps);
    return { downloaded, tracks, tool: 'spotdl' };
  } finally {
    busy = false;
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

// ---- Despacho por herramienta ----

// Detecta la herramienta por el host de la URL: Spotify -> spotdl,
// YouTube -> yt-dlp. null si no es ninguna de las dos.
export function detectTool(url) {
  if (validateSpotifyUrl(url)) return 'spotdl';
  if (validateYouTubeUrl(url)) return 'yt-dlp';
  return null;
}

// Descarga una URL con la herramienta indicada ('yt-dlp' o 'spotdl').
// Sin tool, se autodetecta por el host. La URL tiene que coincidir con
// la herramienta: YouTube con yt-dlp, Spotify con spotdl.
export async function downloadFromUrl(url, tool, deps = {}) {
  const resolved = tool || detectTool(url);
  if (resolved === 'yt-dlp') {
    if (!validateYouTubeUrl(url)) {
      throw fail(400, 'la URL no es de YouTube: yt-dlp solo descarga de YouTube');
    }
    const result = await downloadYouTube(url, deps);
    return { ...result, tool: 'yt-dlp' };
  }
  if (resolved === 'spotdl') {
    if (!validateSpotifyUrl(url)) {
      throw fail(400, 'la URL no es de Spotify: spotdl solo descarga de Spotify');
    }
    return downloadSpotify(url, deps);
  }
  if (tool !== undefined && tool !== null) {
    throw fail(400, "herramienta inválida: usá 'yt-dlp' o 'spotdl'");
  }
  throw fail(400, 'URL inválida: pegá un link de YouTube o de Spotify');
}

// ---- Descarga por búsqueda de texto ----

// Descarga la mejor coincidencia de una búsqueda por texto
// (ej. "Artista - Título"), sin URL. Sin tool, usa 'yt-dlp'.
// - yt-dlp: busca con `ytsearch1:<query>`, toma el primer resultado y
//   descarga ese video como Opus 192.
// - spotdl: le pasa el texto directo a `spotdl download`, que lo busca
//   en Spotify y descarga el audio equivalente desde YouTube Music.
// Igual que downloadFromUrl: Opus 192 en MUSIC_DIR/Artista/Álbum y
// escaneo de la biblioteca al terminar. 400 si la búsqueda está vacía,
// tiene más de 200 caracteres o la herramienta es inválida.
export async function downloadByQuery(query, tool, deps = {}) {
  const q = typeof query === 'string' ? query.trim() : '';
  if (!q) throw fail(400, 'escribí qué canción buscar (por ejemplo, "Artista - Título")');
  if (q.length > 200) throw fail(400, 'la búsqueda no puede tener más de 200 caracteres');
  const resolved = tool || 'yt-dlp';
  if (resolved === 'yt-dlp') {
    const result = await downloadYouTubeItems(
      (run, ytDlp) => resolveSearchItem(q, run, ytDlp),
      deps,
    );
    return { ...result, tool: 'yt-dlp' };
  }
  if (resolved === 'spotdl') {
    return downloadSpotifyItems(async () => [{ title: q, url: q }], deps);
  }
  throw fail(400, "herramienta inválida: usá 'yt-dlp' o 'spotdl'");
}
