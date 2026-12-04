// Obtención e incrustación de portadas para canciones descargadas.
//
// Problema que resuelve: una descarga de YouTube llega sin carátula
// embebida, así que la canción aparece con el placeholder en tarjetas,
// reproductor y karaoke (`GET /api/cover/:id` lee la imagen embebida
// del archivo con music-metadata).
//
// La portada se busca en este orden de preferencia:
//   1. Portada oficial del álbum en Deezer (API gratuita, sin clave),
//      que devuelve la carátula cuadrada del álbum (cover_xl).
//   2. Portada oficial en iTunes Search (API gratuita, sin clave),
//      con el arte a 600x600.
//   3. Miniatura del video de YouTube (siempre disponible cuando la
//      descarga viene de ahí, pero es un fotograma del video, no la
//      carátula del álbum).
//
// La imagen se incrusta en el .opus con ffmpeg, sin recodificar el
// audio: ffmpeg escribe la portada como METADATA_BLOCK_PICTURE en el
// comentario Vorbis del Opus (un flujo de vídeo no funciona en Ogg:
// el muxer rechaza el códec de imagen). `GET /api/cover/:id` la lee
// con music-metadata, igual que las portadas de los archivos que el
// usuario ya tenía.
//
// Nada de esto puede romper una descarga: si ninguna fuente da
// portada, la canción se guarda como hoy (placeholder). Todas las
// funciones de red devuelven null ante cualquier fallo en vez de
// lanzar. Las descargas de spotdl que ya traen portada embebida no se
// tocan (eso se decide en download.js, que lee los metadatos antes de
// buscar portada).

import fs from 'node:fs/promises';
import { foldName } from './enrich.js';

export const DEEZER_BASE_URL = 'https://api.deezer.com';
export const ITUNES_BASE_URL = 'https://itunes.apple.com';
// La portada viaja como un único argumento de ffmpeg (base64): más de
// 1 MB puede chocar con el límite de argumentos del sistema, así que
// las imágenes más grandes se descartan (las cover_xl de Deezer y las
// 600x600 de iTunes suelen pesar entre 50 y 400 KB).
export const MAX_COVER_BYTES = 1024 * 1024;
export const COVER_FETCH_TIMEOUT_MS = 15000;

// Puntaje de coincidencia artista + título (+ álbum si se conoce):
// título exacto +2 (o +1 si uno contiene al otro), artista exacto +2
// (o +1 si uno contiene al otro), álbum exacto +1,5. Se exige al
// menos 3 puntos, como en la elección de grabaciones de MusicBrainz.
function scoreMatch(artist, title, album, gotArtist, gotTitle, gotAlbum) {
  const wantArtist = foldName(artist);
  const wantTitle = foldName(title);
  const wantAlbum = foldName(album);
  let score = 0;
  const gotT = foldName(gotTitle);
  if (gotT && wantTitle) {
    if (gotT === wantTitle) score += 2;
    else if (gotT.includes(wantTitle) || wantTitle.includes(gotT)) score += 1;
  }
  const gotA = foldName(gotArtist);
  if (gotA && wantArtist) {
    if (gotA === wantArtist) score += 2;
    else if (gotA.includes(wantArtist) || wantArtist.includes(gotA)) score += 1;
  }
  if (wantAlbum && gotAlbum && foldName(gotAlbum) === wantAlbum) score += 1.5;
  return score;
}

// Elige la mejor portada de una respuesta de búsqueda de Deezer
// (`{ data: [...] }`) para un artista y un título dados. Devuelve la
// URL de la portada (cover_xl, o cover_big si no hay) o null si nada
// es fiable.
export function pickBestDeezerTrack(data, artist, title, album) {
  const tracks = Array.isArray(data?.data) ? data.data : [];
  if (!artist || !title) return null;
  let best = null;
  let bestScore = 0;
  for (const track of tracks) {
    if (!track || typeof track.title !== 'string') continue;
    const cover = track.album?.cover_xl || track.album?.cover_big || track.album?.cover || null;
    if (typeof cover !== 'string' || !cover) continue;
    const score = scoreMatch(
      artist, title, album,
      track.artist?.name, track.title_short || track.title, track.album?.title,
    );
    if (score >= 3 && score > bestScore) {
      bestScore = score;
      best = cover;
    }
  }
  return best;
}

// Elige la mejor portada de una respuesta de iTunes Search
// (`{ results: [...] }`) para un artista y un título dados. Devuelve
// la URL del arte a 600x600 (artworkUrl100 es de 100x100) o null.
export function pickBestItunesResult(data, artist, title, album) {
  const results = Array.isArray(data?.results) ? data.results : [];
  if (!artist || !title) return null;
  let best = null;
  let bestScore = 0;
  for (const result of results) {
    if (!result || typeof result.trackName !== 'string') continue;
    if (typeof result.artworkUrl100 !== 'string' || !result.artworkUrl100) continue;
    const score = scoreMatch(
      artist, title, album,
      result.artistName, result.trackName, result.collectionName,
    );
    if (score >= 3 && score > bestScore) {
      bestScore = score;
      best = result.artworkUrl100.replace('100x100bb', '600x600bb');
    }
  }
  return best;
}

async function fetchJson(fetchImpl, url) {
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!res || !res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

// Formato de imagen por sus primeros bytes (magic bytes): la
// cabecera Content-Type no siempre es fiable (algunos CDN no la
// mandan o mienten), así que se verifica el contenido.
export function sniffImageFormat(data) {
  if (!Buffer.isBuffer(data) || data.length < 4) return null;
  if (data.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  return null;
}

// Descarga una imagen y devuelve { data, format } (solo JPEG o PNG,
// como máximo MAX_COVER_BYTES) o null si la URL no es una imagen, es
// demasiado grande o algo falla. Nunca lanza.
export async function fetchImage(url, fetchImpl = globalThis.fetch) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { Accept: 'image/*' },
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!res || !res.ok) return null;
  const type = typeof res.headers?.get === 'function'
    ? String(res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim()
    : '';
  if (type && type !== 'image/jpeg' && type !== 'image/png') return null;
  let data;
  try {
    data = Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
  if (data.length === 0 || data.length > MAX_COVER_BYTES) return null;
  const format = sniffImageFormat(data);
  if (!format) return null;
  return { data, format };
}

// Busca la portada oficial del álbum en Deezer. Devuelve
// { data, format } o null.
export async function searchDeezerCover(artist, title, album, fetchImpl = globalThis.fetch) {
  if (!artist || !title) return null;
  const params = new URLSearchParams({ q: `artist:"${artist}" track:"${title}"` });
  const data = await fetchJson(fetchImpl, `${DEEZER_BASE_URL}/search?${params}`);
  const url = pickBestDeezerTrack(data, artist, title, album);
  return url ? fetchImage(url, fetchImpl) : null;
}

// Busca la portada oficial del álbum en iTunes Search. Devuelve
// { data, format } o null.
export async function searchItunesCover(artist, title, album, fetchImpl = globalThis.fetch) {
  if (!artist || !title) return null;
  const params = new URLSearchParams({
    term: `${artist} ${title}`,
    entity: 'song',
    limit: '10',
  });
  const data = await fetchJson(fetchImpl, `${ITUNES_BASE_URL}/search?${params}`);
  const url = pickBestItunesResult(data, artist, title, album);
  return url ? fetchImage(url, fetchImpl) : null;
}

// Busca la portada de una canción en el orden de preferencia del
// módulo: Deezer, iTunes y, como último recurso, la miniatura del
// video de YouTube (item.thumbnailUrl). Devuelve { data, format } o
// null si ninguna fuente da portada. Nunca lanza.
export async function findCover(item, deps = {}) {
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const artist = typeof item?.artist === 'string' ? item.artist.trim() : '';
  const title = typeof item?.title === 'string' ? item.title.trim() : '';
  const album = typeof item?.album === 'string' ? item.album.trim() : null;
  if (artist && title) {
    const fromDeezer = await searchDeezerCover(artist, title, album, fetchImpl);
    if (fromDeezer) return fromDeezer;
    const fromItunes = await searchItunesCover(artist, title, album, fetchImpl);
    if (fromItunes) return fromItunes;
  }
  if (typeof item?.thumbnailUrl === 'string' && item.thumbnailUrl) {
    return fetchImage(item.thumbnailUrl, fetchImpl);
  }
  return null;
}

function u32be(n) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(n >>> 0);
  return buf;
}

function picString(value) {
  const buf = Buffer.from(value, 'utf8');
  return Buffer.concat([u32be(buf.length), buf]);
}

// Bloque de imagen del formato FLAC (METADATA_BLOCK_PICTURE): tipo 3
// (portada frontal), mime, descripción vacía, dimensiones (se leen del
// encabezado PNG; 0 si no se conocen), profundidad, colores y los
// bytes de la imagen.
export function buildPictureBlock(image) {
  const data = image.data;
  const mime = image.format === 'image/png' ? 'image/png' : 'image/jpeg';
  let width = 0;
  let height = 0;
  if (mime === 'image/png' && data.length >= 24 && data.readUInt32BE(0) === 0x89504e47) {
    width = data.readUInt32BE(16);
    height = data.readUInt32BE(20);
  }
  return Buffer.concat([
    u32be(3), picString(mime), picString(''),
    u32be(width), u32be(height), u32be(24), u32be(0),
    u32be(data.length), data,
  ]);
}

// Incrusta una portada en un .opus con ffmpeg, copiando el audio sin
// recodificar: la portada se escribe como METADATA_BLOCK_PICTURE en
// el comentario Vorbis (los metadatos que ya tenga el archivo se
// conservan). Escribe a un temporal y lo renombra sobre el original.
// Devuelve true si quedó incrustada, false si algo falló (nunca
// lanza: sin portada la descarga igual sirve, solo se ve el
// placeholder). `run` es el ejecutor inyectable (misma firma que en
// download.js).
export async function embedCover(file, image, run, ffmpeg = 'ffmpeg') {
  if (!image || !Buffer.isBuffer(image.data) || image.data.length === 0) return false;
  const tmp = `${file}.cover.opus`;
  const block = buildPictureBlock(image);
  const args = [
    '-y', '-i', file, '-c:a', 'copy',
    '-metadata', `METADATA_BLOCK_PICTURE=${block.toString('base64')}`,
    tmp,
  ];
  try {
    await run(ffmpeg, args);
    await fs.rename(tmp, file);
    return true;
  } catch (err) {
    console.error('No se pudo incrustar la portada en', file, err.message);
    await fs.rm(tmp, { force: true }).catch(() => {});
    return false;
  }
}
