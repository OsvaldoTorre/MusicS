// Tests de obtención e incrustación de portadas (ver server/src/cover.js):
// elección de la mejor portada en Deezer/iTunes, descarga de la imagen,
// incrustación en el .opus con ffmpeg (METADATA_BLOCK_PICTURE) y que la
// descarga siga funcionando sin portada. La red siempre se simula,
// salvo el test final, que usa ffmpeg real y music-metadata para
// confirmar que la portada queda legible como la lee /api/cover/:id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { parseFile } from 'music-metadata';
import {
  pickBestDeezerTrack,
  pickBestItunesResult,
  sniffImageFormat,
  fetchImage,
  searchDeezerCover,
  searchItunesCover,
  findCover,
  buildPictureBlock,
  embedCover,
  MAX_COVER_BYTES,
} from '../src/cover.js';
import { tagOpusFile } from '../src/enrich.js';

// PNG 1x1 rojo.
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb4, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// JPEG mínimo (solo cabecera SOI + marcador, suficiente para el sniff).
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);

const DEEZER_SELENA = {
  data: [
    {
      title: 'Amor Prohibido',
      title_short: 'Amor Prohibido',
      artist: { name: 'Selena' },
      album: {
        title: 'Amor Prohibido',
        cover_xl: 'https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg',
      },
    },
    {
      title: 'Amor Prohibido (Live)',
      title_short: 'Amor Prohibido',
      artist: { name: 'Selena' },
      album: {
        title: 'The Last Concert (Live from Astrodome)',
        cover_xl: 'https://cdn-images.dzcdn.net/images/cover/live/1000x1000-000000-80-0-0.jpg',
      },
    },
  ],
};

const ITUNES_SELENA = {
  results: [
    {
      trackName: 'Amor Prohibido',
      artistName: 'Selena',
      collectionName: 'Amor Prohibido',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/abc/100x100bb.jpg',
    },
    {
      trackName: 'Amor Prohibido (Live From Astrodome)',
      artistName: 'Selena',
      collectionName: 'The Last Concert (Live from Astrodome)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/live/100x100bb.jpg',
    },
  ],
};

function imageResponse(data, contentType = 'image/png') {
  return {
    ok: true,
    headers: { get: () => contentType },
    arrayBuffer: async () => data,
  };
}

function jsonResponse(data) {
  return { ok: true, json: async () => data };
}

test('pickBestDeezerTrack elige la portada del álbum que coincide', () => {
  assert.equal(
    pickBestDeezerTrack(DEEZER_SELENA, 'Selena', 'Amor Prohibido', 'Amor Prohibido'),
    'https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg',
  );
  // Sin álbum conocido: sigue eligiendo la coincidencia exacta.
  assert.equal(
    pickBestDeezerTrack(DEEZER_SELENA, 'Selena', 'Amor Prohibido', null),
    'https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg',
  );
});

test('pickBestDeezerTrack devuelve null sin coincidencia fiable', () => {
  assert.equal(pickBestDeezerTrack(DEEZER_SELENA, 'Shakira', 'Amor Prohibido', null), null);
  assert.equal(pickBestDeezerTrack(DEEZER_SELENA, 'Selena', 'Bidi Bidi Bom Bom', null), null);
  assert.equal(pickBestDeezerTrack({}, 'Selena', 'Amor Prohibido', null), null);
  assert.equal(pickBestDeezerTrack({ data: [{ title: 'X' }] }, 'Selena', 'Amor Prohibido', null), null);
});

test('pickBestItunesResult devuelve el arte a 600x600', () => {
  assert.equal(
    pickBestItunesResult(ITUNES_SELENA, 'Selena', 'Amor Prohibido', 'Amor Prohibido'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/abc/600x600bb.jpg',
  );
  assert.equal(pickBestItunesResult(ITUNES_SELENA, 'Selena', 'Otra', null), null);
  assert.equal(pickBestItunesResult({}, 'Selena', 'Amor Prohibido', null), null);
});

test('sniffImageFormat distingue PNG, JPEG y resto por magic bytes', () => {
  assert.equal(sniffImageFormat(PNG), 'image/png');
  assert.equal(sniffImageFormat(JPEG), 'image/jpeg');
  assert.equal(sniffImageFormat(Buffer.from('hola')), null);
  assert.equal(sniffImageFormat(null), null);
});

test('fetchImage devuelve la imagen solo si es JPEG/PNG y cabe', async () => {
  assert.deepEqual(
    await fetchImage('https://example.com/c.jpg', async () => imageResponse(JPEG, 'image/jpeg')),
    { data: JPEG, format: 'image/jpeg' },
  );
  // Content-Type que miente: manda el sniff (PNG real con tipo jpeg).
  assert.deepEqual(
    await fetchImage('https://example.com/c.png', async () => imageResponse(PNG, 'image/jpeg')),
    { data: PNG, format: 'image/png' },
  );
  // No es una imagen.
  assert.equal(
    await fetchImage('https://example.com/c', async () => ({
      ok: true,
      headers: { get: () => 'text/html' },
      arrayBuffer: async () => Buffer.from('<html>'),
    })),
    null,
  );
  // Respuesta no-OK.
  assert.equal(
    await fetchImage('https://example.com/c', async () => ({ ok: false })),
    null,
  );
  // Demasiado grande.
  assert.equal(
    await fetchImage('https://example.com/c', async () => imageResponse(Buffer.alloc(MAX_COVER_BYTES + 1))),
    null,
  );
  // Sin red: null, no lanza.
  assert.equal(
    await fetchImage('https://example.com/c', async () => { throw new Error('sin red'); }),
    null,
  );
  // URL inválida: null.
  assert.equal(await fetchImage('no-es-url', async () => imageResponse(PNG)), null);
});

test('searchDeezerCover busca y descarga la portada oficial', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url).includes('api.deezer.com')) return jsonResponse(DEEZER_SELENA);
    return imageResponse(PNG);
  };
  const cover = await searchDeezerCover('Selena', 'Amor Prohibido', 'Amor Prohibido', fetchImpl);
  assert.deepEqual(cover, { data: PNG, format: 'image/png' });
  assert.ok(seen[0].includes('api.deezer.com/search'));
  assert.ok(seen[1].includes('cdn-images.dzcdn.net'));
});

test('searchItunesCover busca y descarga la portada a 600x600', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url).includes('itunes.apple.com')) return jsonResponse(ITUNES_SELENA);
    return imageResponse(PNG);
  };
  const cover = await searchItunesCover('Selena', 'Amor Prohibido', 'Amor Prohibido', fetchImpl);
  assert.deepEqual(cover, { data: PNG, format: 'image/png' });
  assert.ok(seen[0].includes('itunes.apple.com/search'));
  // La imagen pedida es la de 600x600, no la de 100x100.
  assert.ok(seen[1].includes('600x600bb.jpg'));
});

test('findCover prefiere Deezer, luego iTunes, luego la miniatura', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.deezer.com')) return jsonResponse(DEEZER_SELENA);
    if (String(url).includes('itunes.apple.com')) return jsonResponse(ITUNES_SELENA);
    return imageResponse(PNG);
  };
  // Deezer acierta: ni iTunes ni la miniatura se piden.
  let cover = await findCover(
    { artist: 'Selena', title: 'Amor Prohibido', album: 'Amor Prohibido', thumbnailUrl: 'https://i.ytimg.com/vi/x/hqdefault.jpg' },
    { fetchImpl },
  );
  assert.deepEqual(cover, { data: PNG, format: 'image/png' });
  assert.equal(calls.filter((u) => u.includes('itunes.apple.com')).length, 0);
  assert.equal(calls.filter((u) => u.includes('ytimg.com')).length, 0);

  // Deezer falla: cae a iTunes.
  calls.length = 0;
  const fetchNoDeezer = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.deezer.com')) return jsonResponse({ data: [] });
    if (String(url).includes('itunes.apple.com')) return jsonResponse(ITUNES_SELENA);
    return imageResponse(PNG);
  };
  cover = await findCover(
    { artist: 'Selena', title: 'Amor Prohibido', album: null, thumbnailUrl: 'https://i.ytimg.com/vi/x/hqdefault.jpg' },
    { fetchImpl: fetchNoDeezer },
  );
  assert.deepEqual(cover, { data: PNG, format: 'image/png' });
  assert.ok(calls.some((u) => u.includes('itunes.apple.com')));

  // Ni Deezer ni iTunes: la miniatura.
  calls.length = 0;
  const fetchOnlyThumb = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.deezer.com') || String(url).includes('itunes.apple.com')) {
      return jsonResponse({ data: [], results: [] });
    }
    return imageResponse(PNG);
  };
  cover = await findCover(
    { artist: 'Selena', title: 'Amor Prohibido', album: null, thumbnailUrl: 'https://i.ytimg.com/vi/x/hqdefault.jpg' },
    { fetchImpl: fetchOnlyThumb },
  );
  assert.deepEqual(cover, { data: PNG, format: 'image/png' });
  assert.ok(calls.some((u) => u.includes('ytimg.com')));
});

test('findCover devuelve null si nada da portada y nunca lanza', async () => {
  const failing = async () => { throw new Error('sin red'); };
  assert.equal(
    await findCover({ artist: 'Selena', title: 'Amor Prohibido', thumbnailUrl: 'https://i.ytimg.com/vi/x/hqdefault.jpg' }, { fetchImpl: failing }),
    null,
  );
  assert.equal(
    await findCover({ artist: '', title: '' }, { fetchImpl: failing }),
    null,
  );
  // Sin artista/título no se busca en Deezer/iTunes, pero la miniatura sí.
  const thumbOnly = async (url) => {
    assert.ok(String(url).includes('ytimg.com'), 'solo se pide la miniatura: ' + url);
    return imageResponse(PNG);
  };
  assert.deepEqual(
    await findCover({ artist: null, title: 'Algo', thumbnailUrl: 'https://i.ytimg.com/vi/x/hqdefault.jpg' }, { fetchImpl: thumbOnly }),
    { data: PNG, format: 'image/png' },
  );
});

test('buildPictureBlock arma un bloque tipo 3 con el mime y los datos', () => {
  const block = buildPictureBlock({ data: PNG, format: 'image/png' });
  assert.equal(block.readUInt32BE(0), 3);
  assert.ok(block.includes(Buffer.from('image/png')));
  assert.ok(block.includes(PNG));
});

// Ejecutor falso que simula ffmpeg: copia la entrada a la salida en
// los llamados con '-y' (etiquetado e incrustación de portada).
function fakeFfmpegRun() {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args[0] === '-y') {
      const input = args[args.indexOf('-i') + 1];
      const output = args.at(-1);
      await fs.copyFile(input, output);
      return { stdout: '', stderr: '' };
    }
    throw new Error('comando inesperado: ' + [cmd, ...args].join(' '));
  };
  return { run, calls };
}

test('embedCover llama a ffmpeg con METADATA_BLOCK_PICTURE y renombra', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-cover-'));
  const file = path.join(tmp, 'cancion.opus');
  await fs.writeFile(file, 'audio');
  const { run, calls } = fakeFfmpegRun();
  assert.equal(await embedCover(file, { data: PNG, format: 'image/png' }, run), true);
  const coverCall = calls.find((c) => c.some((a) => String(a).startsWith('METADATA_BLOCK_PICTURE=')));
  assert.ok(coverCall, 'ffmpeg recibió la portada');
  assert.ok(coverCall.includes('-c:a') && coverCall.includes('copy'));
  // El temporal se renombró sobre el original.
  assert.equal(await fs.readFile(file, 'utf8'), 'audio');
  await assert.rejects(fs.access(`${file}.cover.opus`));
  // El bloque que se pasó es un picture block válido (tipo 3).
  const meta = coverCall.find((a) => String(a).startsWith('METADATA_BLOCK_PICTURE='));
  const block = Buffer.from(meta.split('=')[1], 'base64');
  assert.equal(block.readUInt32BE(0), 3);
  assert.ok(block.includes(PNG));
  await fs.rm(tmp, { recursive: true, force: true });
});

test('embedCover devuelve false sin imagen o si ffmpeg falla, sin dejar basura', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-cover-'));
  const file = path.join(tmp, 'cancion.opus');
  await fs.writeFile(file, 'audio');
  const { run } = fakeFfmpegRun();
  assert.equal(await embedCover(file, null, run), false);
  assert.equal(await embedCover(file, { data: Buffer.alloc(0), format: 'image/png' }, run), false);
  const failingRun = async () => { throw new Error('ffmpeg roto'); };
  assert.equal(await embedCover(file, { data: PNG, format: 'image/png' }, failingRun), false);
  await assert.rejects(fs.access(`${file}.cover.opus`));
  assert.equal(await fs.readFile(file, 'utf8'), 'audio');
  await fs.rm(tmp, { recursive: true, force: true });
});

// ---- Verificación en vivo con ffmpeg real ----

function realRun(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 30000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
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

test('en vivo: ffmpeg incrusta la portada en un Opus y music-metadata la lee', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-cover-'));
  const file = path.join(tmp, 'Selena - Amor Prohibido.opus');
  const coverPath = path.join(tmp, 'cover.png');
  // Opus de prueba (1 s de tono) y portada PNG real.
  await realRun('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'libopus', '-b:a', '32k', file]);
  await realRun('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=300x300', '-frames:v', '1', coverPath]);
  const image = { data: await fs.readFile(coverPath), format: 'image/png' };
  // Igual que el flujo de descarga: primero etiquetar, luego portada.
  assert.equal(await tagOpusFile(file, { title: 'Amor Prohibido', artist: 'Selena', album: 'Amor Prohibido' }, realRun), true);
  assert.equal(await embedCover(file, image, realRun), true);
  // Lo que lee /api/cover/:id (music-metadata sobre el archivo).
  const meta = await parseFile(file);
  assert.equal(meta.common.title, 'Amor Prohibido');
  assert.equal(meta.common.artist, 'Selena');
  assert.equal(meta.common.album, 'Amor Prohibido');
  const picture = meta.common.picture?.[0];
  assert.ok(picture, 'la portada quedó embebida y legible');
  assert.equal(picture.format, 'image/png');
  assert.equal(picture.data.length, image.data.length);
  assert.ok(Buffer.from(picture.data).equals(image.data), 'los bytes de la portada son los mismos');
  await fs.rm(tmp, { recursive: true, force: true });
});
