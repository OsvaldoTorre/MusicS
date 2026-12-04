// Enriquecimiento de metadatos de canciones descargadas.
//
// Problema que resuelve: una descarga de YouTube casi nunca trae
// artista ni álbum. yt-dlp solo llena `artist`/`album` con metadatos
// de YouTube Music (que un video común no tiene), así que el ítem
// llegaba con el artista = nombre del canal, álbum = null ("Singles")
// y, como la descarga tampoco embebía etiquetas, el escaneo dejaba la
// canción solo con el nombre del archivo: sin artista, sin álbum y
// sin letra (el trabajo de letras necesita artista + título).
//
// El enriquecimiento corre ANTES de guardar el archivo en su lugar
// final, en este orden de preferencia:
//   a. Los metadatos que ya traiga la descarga (Spotify/spotdl o los
//      que yt-dlp sí pudo extraer): si ya hay artista y álbum, no se
//      toca nada.
//   b. Parseo del título del video ("Artista - Título") cuando no hay
//      artista o el artista viene del nombre del canal/uploader.
//   c. Búsqueda en MusicBrainz (API gratuita, sin clave) con artista
//      + título para identificar el álbum (y el nombre canónico del
//      artista). Respeta su límite de 1 petición por segundo.
//
// Después de enriquecer, el archivo se etiqueta con ffmpeg (copia de
// audio, sin recodificar) y se guarda en MUSIC_DIR/Artista/Álbum/.
//
// Nada de esto puede romper una descarga: si no se identifica nada,
// la canción se guarda como hoy (artista "Sin artista" o el del canal,
// álbum "Singles") y la descarga sigue funcionando. Todas las funciones
// de red devuelven null ante cualquier fallo en vez de lanzar.

import fs from 'node:fs/promises';

export const MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org';
// MusicBrainz exige un User-Agent propio y descriptivo.
export const MUSICBRAINZ_USER_AGENT = 'MusicS/1.0 ( https://github.com/OsvaldoTorre/MusicS )';
// Límite de MusicBrainz: 1 petición por segundo.
export const MUSICBRAINZ_REQUEST_DELAY_MS = 1100;

const sleepDefault = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Normaliza para comparar nombres sin importar mayúsculas ni acentos.
export function foldName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Quita del título del video los sufijos entre paréntesis o corchetes
// que describen el video y no la canción: "(Official Video)",
// "[Official Audio]", "(Video Oficial)", "(Lyric Video)", "(HD)",
// "(Remastered)", etc. Lo demás se deja intacto.
export function cleanVideoTitle(title) {
  return String(title || '')
    .replace(
      /\s*[\(\[][^\)\]]*(official|oficial|video|audio|lyric|letra|\bhd\b|4k|remaster(?:ed)?)[^\)\]]*[\)\]]/gi,
      '',
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const TITLE_SEPARATORS = [' - ', ' – ', ' — '];

// Separa "Artista - Título" (con guion, raya corta o raya larga) en
// { artist, title } después de limpiar el título del video. null si no
// hay separador o alguno de los dos lados queda vacío.
export function parseTitleArtist(rawTitle) {
  const title = cleanVideoTitle(rawTitle);
  for (const sep of TITLE_SEPARATORS) {
    const idx = title.indexOf(sep);
    if (idx <= 0) continue;
    const artist = title.slice(0, idx).trim();
    const rest = title.slice(idx + sep.length).trim();
    if (artist && rest) return { artist, title: rest };
  }
  return null;
}

// Elige el álbum de una grabación de MusicBrainz. El buscador de
// grabaciones suele devolver primero recopilatorios ("VH1: Las 100+..."),
// así que se prefiere, en orden:
//   1. Un lanzamiento con el mismo título que la canción y de tipo
//      álbum (el álbum homónimo, p. ej. "Amor Prohibido").
//   2. Un álbum de estudio (tipo "Album" sin "Compilation").
//   3. Un lanzamiento con el mismo título que la canción (single).
//   4. El primer lanzamiento que traiga la grabación.
// null si la grabación no trae lanzamientos.
function albumFromRecording(recording, title) {
  const releases = (Array.isArray(recording?.releases) ? recording.releases : [])
    .filter((r) => r && typeof r.title === 'string' && r.title.trim());
  if (releases.length === 0) return null;
  const wantTitle = foldName(title);
  const isAlbum = (r) => (r['release-group'] || {})['primary-type'] === 'Album';
  const isCompilation = (r) => ((r['release-group'] || {})['secondary-types'] || []).includes('Compilation');
  return (
    releases.find((r) => isAlbum(r) && foldName(r.title) === wantTitle)?.title
    || releases.find((r) => isAlbum(r) && !isCompilation(r))?.title
    || releases.find((r) => foldName(r.title) === wantTitle)?.title
    || releases[0].title
  );
}

// Nombre del artista de un artist-credit de MusicBrainz, respetando
// las frases de unión ("Selena y Los Dinos").
function artistCreditName(recording) {
  const credit = Array.isArray(recording?.['artist-credit']) ? recording['artist-credit'] : [];
  const name = credit.map((c) => `${c?.name || c?.artist?.name || ''}${c?.joinphrase || ''}`).join('').trim();
  return name || null;
}

// Elige la mejor grabación de una respuesta de búsqueda de MusicBrainz
// para un artista y un título dados. Puntaje: título exacto +2 (o +1 si
// uno contiene al otro), artista exacto +2 (o +1 si uno contiene al
// otro), +0,5 si trae lanzamientos. Se exige al menos 3 puntos, así un
// título exacto con el artista entre los créditos alcanza, pero una
// coincidencia parcial de un solo lado no. Devuelve
// { artist, album } (album puede ser null) o null si nada es fiable.
export function pickBestRecording(data, artist, title) {
  const recordings = Array.isArray(data?.recordings) ? data.recordings : [];
  const wantArtist = foldName(artist);
  const wantTitle = foldName(title);
  if (!wantArtist || !wantTitle) return null;

  let best = null;
  let bestScore = 0;
  for (const rec of recordings) {
    if (!rec || typeof rec.title !== 'string') continue;
    const recTitle = foldName(rec.title);
    const recArtist = foldName(artistCreditName(rec));
    let score = 0;
    if (recTitle === wantTitle) score += 2;
    else if (recTitle.includes(wantTitle) || wantTitle.includes(recTitle)) score += 1;
    if (recArtist && recArtist === wantArtist) score += 2;
    else if (recArtist && (recArtist.includes(wantArtist) || wantArtist.includes(recArtist))) score += 1;
    if (Array.isArray(rec.releases) && rec.releases.length > 0) score += 0.5;
    if (score < 3) continue;
    // Desempate entre grabaciones igual de buenas: la que tenga mejor
    // álbum (estudio antes que recopilatorio) gana.
    const releases = Array.isArray(rec.releases) ? rec.releases : [];
    const hasStudioAlbum = releases.some((r) => {
      const rg = r?.['release-group'] || {};
      return rg['primary-type'] === 'Album' && !(rg['secondary-types'] || []).includes('Compilation');
    });
    const total = score + (hasStudioAlbum ? 1 : 0);
    if (total > bestScore) {
      bestScore = total;
      best = rec;
    }
  }
  if (!best) return null;
  return { artist: artistCreditName(best), album: albumFromRecording(best, title) };
}

// Última petición a MusicBrainz (compartida por todas las llamadas):
// el throttle espera lo que falte hasta 1,1 s desde la anterior.
let lastMbRequestAt = 0;

async function searchMusicBrainz(artist, title, deps = {}) {
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const sleep = deps.sleep || sleepDefault;
  const wait = MUSICBRAINZ_REQUEST_DELAY_MS - (Date.now() - lastMbRequestAt);
  if (wait > 0) await sleep(wait);
  lastMbRequestAt = Date.now();

  const params = new URLSearchParams({
    query: `recording:"${title}" AND artist:"${artist}"`,
    fmt: 'json',
    limit: '10',
  });
  let res;
  try {
    res = await fetchImpl(`${MUSICBRAINZ_BASE_URL}/ws/2/recording/?${params}`, {
      headers: { 'User-Agent': MUSICBRAINZ_USER_AGENT, Accept: 'application/json' },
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

// Enriquece un ítem { title, artist, album, artistFromChannel? }:
// parsea "Artista - Título" si falta el artista o viene del canal, y
// busca el álbum en MusicBrainz si falta. Nunca lanza: ante cualquier
// fallo devuelve lo que se pudo identificar (título limpio, artista y
// álbum o null). deps: fetchImpl, sleep (inyectables para tests).
export async function enrichItem(item, deps = {}) {
  let title = typeof item?.title === 'string' ? item.title.trim() : '';
  let artist = typeof item?.artist === 'string' ? item.artist.trim() : null;
  let album = typeof item?.album === 'string' ? item.album.trim() : null;

  // b) Parseo "Artista - Título" cuando no hay artista o el artista
  // viene del nombre del canal/uploader (no es un metadato real).
  if (title) {
    const parsed = parseTitleArtist(title);
    if (parsed && (!artist || item.artistFromChannel)) {
      artist = parsed.artist;
      title = parsed.title;
    }
  }

  // c) MusicBrainz para el álbum (y el artista canónico) si falta el álbum.
  if (artist && title && !album) {
    try {
      const data = await searchMusicBrainz(artist, title, deps);
      const best = pickBestRecording(data, artist, title);
      if (best) {
        if (best.artist) artist = best.artist;
        if (best.album) album = best.album;
      }
    } catch (err) {
      console.error('MusicBrainz: no se pudo identificar', title, err.message);
    }
  }
  return { title: title || 'Sin título', artist: artist || null, album: album || null };
}

// Escribe artista/título/álbum en un .opus con ffmpeg, copiando el
// audio sin recodificar (`-c copy` + `-map_metadata -1` + los tres
// `-metadata`). Escribe a un temporal y lo renombra sobre el original.
// Devuelve true si quedó etiquetado, false si algo falló (nunca lanza:
// sin etiquetas la descarga igual sirve, solo se pierde la info).
// `run` es el ejecutor inyectable (misma firma que en download.js).
export async function tagOpusFile(file, metadata, run, ffmpeg = 'ffmpeg') {
  const title = typeof metadata?.title === 'string' ? metadata.title.trim() : '';
  const artist = typeof metadata?.artist === 'string' ? metadata.artist.trim() : '';
  const album = typeof metadata?.album === 'string' ? metadata.album.trim() : '';
  if (!title && !artist && !album) return false;
  const tmp = `${file}.tagged.opus`;
  const args = ['-y', '-i', file, '-map', '0', '-c', 'copy', '-map_metadata', '-1'];
  if (title) args.push('-metadata', `title=${title}`);
  if (artist) args.push('-metadata', `artist=${artist}`);
  if (album) args.push('-metadata', `album=${album}`);
  args.push(tmp);
  try {
    await run(ffmpeg, args);
    await fs.rename(tmp, file);
    return true;
  } catch (err) {
    console.error('No se pudieron escribir los metadatos de', file, err.message);
    await fs.rm(tmp, { force: true }).catch(() => {});
    return false;
  }
}
