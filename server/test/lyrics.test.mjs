// Tests de la búsqueda de letras LRC faltantes (server/src/lyrics.js).
// Sin llamadas reales a lrclib: el fetch se inyecta y es falso, y la
// base se reemplaza por un objeto con prepare().all().
// La pausa entre peticiones también se inyecta (sleep falso), así los
// tests no tardan el segundo real por canción.

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  LYRICS_REQUEST_DELAY_MS,
  DURATION_TOLERANCE_SECONDS,
  findMissingLyrics,
  fetchSyncedLyrics,
  getLyricsJobStatus,
  hasLrcFile,
  isLyricsJobRunning,
  lrcPathFor,
  pickBestResult,
  resetLyricsJobStatus,
  startLyricsJob,
} from '../src/lyrics.js';

const LRC = '[00:01.00]Primera línea\n[00:05.00]Segunda línea\n';

function fakeDb(tracks) {
  return { prepare: () => ({ all: () => tracks }) };
}

function track(overrides = {}) {
  return {
    id: 1,
    path: '/music/cancion.mp3',
    title: 'Canción',
    artist: 'Artista',
    album: 'Álbum',
    duration: 200,
    ...overrides,
  };
}

// Fetch falso que responde según la URL: /api/get devuelve `get` y
// /api/search devuelve `search` (o 404 si son null). Registra las URLs.
function fakeFetch({ get = null, search = null } = {}) {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (String(url).includes('/api/get')) {
      if (get === null) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => get };
    }
    if (String(url).includes('/api/search')) {
      if (search === null) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => search };
    }
    throw new Error('URL inesperada: ' + url);
  };
  return { fetchImpl, urls };
}

async function makeMusicDir(files = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-lyrics-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  return dir;
}

test('pickBestResult elige el de duración cercana con letra y descarta sin letra', () => {
  const results = [
    { trackName: 'A', duration: 250, syncedLyrics: LRC },
    { trackName: 'B', duration: 201, syncedLyrics: null },
    { trackName: 'C', duration: 203, syncedLyrics: LRC },
    { trackName: 'D', duration: 199, syncedLyrics: '[00:01.00]Otra\n' },
  ];
  // Duración del track: 200. C (203) y D (199) están dentro de la
  // tolerancia; D está más cerca (1 s vs 3 s). B se descarta por no
  // tener letra y A por estar a 50 s.
  assert.equal(pickBestResult(results, 200), results[3]);
  assert.equal(pickBestResult(results, 200).syncedLyrics, '[00:01.00]Otra\n');
});

test('pickBestResult devuelve null si ninguno está dentro de la tolerancia', () => {
  const results = [
    { duration: 100, syncedLyrics: LRC },
    { duration: 300, syncedLyrics: LRC },
  ];
  assert.equal(pickBestResult(results, 200), null);
});

test('pickBestResult sin duración del track usa el primer resultado con letra', () => {
  const results = [
    { duration: 100, syncedLyrics: null },
    { duration: 300, syncedLyrics: LRC },
  ];
  assert.equal(pickBestResult(results, null), results[1]);
  assert.equal(pickBestResult(results, undefined), results[1]);
  assert.equal(pickBestResult([], 200), null);
  assert.equal(pickBestResult(null, 200), null);
});

test('lrcPathFor y hasLrcFile usan el mismo nombre base que el audio', async () => {
  const dir = await makeMusicDir({ 'Tema.mp3': '', 'Otro.flac': '' });
  await fs.writeFile(path.join(dir, 'Tema.lrc'), LRC);
  assert.equal(lrcPathFor(path.join(dir, 'Tema.mp3')), path.join(dir, 'Tema.lrc'));
  assert.equal(lrcPathFor(path.join(dir, 'Otro.flac')), path.join(dir, 'Otro.lrc'));
  assert.equal(hasLrcFile(path.join(dir, 'Tema.mp3')), true);
  assert.equal(hasLrcFile(path.join(dir, 'Otro.flac')), false);
  await fs.rm(dir, { recursive: true, force: true });
});

test('fetchSyncedLyrics usa /api/get con artista, título, álbum y duración', async () => {
  const { fetchImpl, urls } = fakeFetch({
    get: { syncedLyrics: LRC, duration: 200 },
  });
  const lyrics = await fetchSyncedLyrics(track(), fetchImpl);
  assert.equal(lyrics, LRC);
  assert.equal(urls.length, 1);
  const url = new URL(urls[0]);
  assert.equal(url.hostname, 'lrclib.net');
  assert.equal(url.pathname, '/api/get');
  assert.equal(url.searchParams.get('artist_name'), 'Artista');
  assert.equal(url.searchParams.get('track_name'), 'Canción');
  assert.equal(url.searchParams.get('album_name'), 'Álbum');
  assert.equal(url.searchParams.get('duration'), '200');
});

test('fetchSyncedLyrics cae a /api/search si /api/get no trae letra', async () => {
  const { fetchImpl, urls } = fakeFetch({
    get: { plainLyrics: 'letra sin sincronizar' },
    search: [
      { duration: 400, syncedLyrics: LRC },
      { duration: 202, syncedLyrics: '[00:01.00]La correcta\n' },
    ],
  });
  const lyrics = await fetchSyncedLyrics(track({ duration: 200 }), fetchImpl);
  assert.equal(lyrics, '[00:01.00]La correcta\n');
  assert.equal(urls.length, 2);
  assert.ok(String(urls[1]).includes('/api/search'));
  const searchUrl = new URL(urls[1]);
  assert.equal(searchUrl.searchParams.get('artist_name'), 'Artista');
  assert.equal(searchUrl.searchParams.get('track_name'), 'Canción');
});

test('fetchSyncedLyrics devuelve null sin título o sin artista (sin pedir nada)', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: true, json: async () => ({}) }; };
  assert.equal(await fetchSyncedLyrics(track({ title: '' }), fetchImpl), null);
  assert.equal(await fetchSyncedLyrics(track({ artist: null }), fetchImpl), null);
  assert.equal(calls, 0);
});

test('el trabajo escribe el .lrc cuando lrclib lo devuelve y reescanea al final', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Cancion.mp3': '' });
  const { fetchImpl } = fakeFetch({ get: { syncedLyrics: LRC } });
  let scans = 0;
  const status = await findMissingLyrics({
    db: fakeDb([track({ path: path.join(dir, 'Cancion.mp3') })]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => { scans += 1; return 1; },
  });
  assert.equal(await fs.readFile(path.join(dir, 'Cancion.lrc'), 'utf8'), LRC);
  assert.equal(status.status, 'done');
  assert.equal(status.total, 1);
  assert.equal(status.processed, 1);
  assert.equal(status.found, 1);
  assert.equal(status.notFound, 0);
  assert.equal(status.errors, 0);
  assert.equal(status.current, null);
  assert.equal(scans, 1);
  assert.equal(isLyricsJobRunning(), false);
  await fs.rm(dir, { recursive: true, force: true });
});

test('el trabajo no busca (ni escribe) los tracks que ya tienen .lrc', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Con.mp3': '', 'Con.lrc': '[00:01.00]Ya la tenía\n', 'Sin.mp3': '' });
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: true, json: async () => ({ syncedLyrics: LRC }) };
  };
  const status = await findMissingLyrics({
    db: fakeDb([
      track({ id: 1, path: path.join(dir, 'Con.mp3') }),
      track({ id: 2, path: path.join(dir, 'Sin.mp3'), title: 'Otra' }),
    ]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => 2,
  });
  // Solo se buscó la canción sin .lrc; la otra mantuvo su archivo.
  assert.equal(calls, 1);
  assert.equal(await fs.readFile(path.join(dir, 'Con.lrc'), 'utf8'), '[00:01.00]Ya la tenía\n');
  assert.equal(await fs.readFile(path.join(dir, 'Sin.lrc'), 'utf8'), LRC);
  assert.equal(status.total, 1);
  assert.equal(status.found, 1);
  await fs.rm(dir, { recursive: true, force: true });
});

test('el trabajo deja pendiente el track cuando lrclib no tiene la letra', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Rara.mp3': '' });
  const { fetchImpl } = fakeFetch({ get: null, search: [] });
  const status = await findMissingLyrics({
    db: fakeDb([track({ path: path.join(dir, 'Rara.mp3') })]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => 1,
  });
  await assert.rejects(fs.readFile(path.join(dir, 'Rara.lrc'), 'utf8'));
  assert.equal(status.status, 'done');
  assert.equal(status.found, 0);
  assert.equal(status.notFound, 1);
  assert.equal(status.errors, 0);
  await fs.rm(dir, { recursive: true, force: true });
});

test('el trabajo cuenta como error la escritura fallida y sigue con el siguiente', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Mala.mp3': '', 'Buena.mp3': '' });
  // El .lrc de "Mala" ya existe como carpeta: escribir el archivo ahí
  // falla (EISDIR) aunque lrclib devuelva la letra.
  await fs.mkdir(path.join(dir, 'Mala.lrc'));
  const { fetchImpl } = fakeFetch({ get: { syncedLyrics: LRC } });
  const status = await findMissingLyrics({
    db: fakeDb([
      track({ id: 1, path: path.join(dir, 'Mala.mp3'), title: 'Mala' }),
      track({ id: 2, path: path.join(dir, 'Buena.mp3'), title: 'Buena' }),
    ]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => 2,
  });
  assert.equal(status.status, 'done');
  assert.equal(status.processed, 2);
  assert.equal(status.errors, 1);
  assert.equal(status.found, 1);
  assert.equal(await fs.readFile(path.join(dir, 'Buena.lrc'), 'utf8'), LRC);
  await fs.rm(dir, { recursive: true, force: true });
});

test('el límite de velocidad es configurable: el delay inyectado se respeta entre canciones', async () => {
  resetLyricsJobStatus();
  assert.equal(LYRICS_REQUEST_DELAY_MS, 1000);
  assert.equal(DURATION_TOLERANCE_SECONDS, 5);
  const dir = await makeMusicDir({ 'Uno.mp3': '', 'Dos.mp3': '' });
  const { fetchImpl } = fakeFetch({ get: { syncedLyrics: LRC } });
  const delays = [];
  const status = await findMissingLyrics({
    db: fakeDb([
      track({ id: 1, path: path.join(dir, 'Uno.mp3') }),
      track({ id: 2, path: path.join(dir, 'Dos.mp3'), title: 'Dos' }),
    ]),
    fetchImpl,
    delayMs: 250,
    sleep: async (ms) => { delays.push(ms); },
    scan: async () => 2,
  });
  // Una pausa de 250 ms entre las dos canciones (no después de la última).
  assert.deepEqual(delays, [250]);
  assert.equal(status.found, 2);
  await fs.rm(dir, { recursive: true, force: true });
});

test('el estado y el progreso se actualizan mientras el trabajo corre', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Lenta.mp3': '', 'Otra.mp3': '' });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetchImpl = async (url) => {
    if (String(url).includes('/api/get')) {
      await gate;
      return { ok: true, json: async () => ({ syncedLyrics: LRC }) };
    }
    return { ok: false, json: async () => ({}) };
  };
  const promise = findMissingLyrics({
    db: fakeDb([
      track({ id: 1, path: path.join(dir, 'Lenta.mp3') }),
      track({ id: 2, path: path.join(dir, 'Otra.mp3'), title: 'Otra' }),
    ]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => 2,
  });
  // Mientras la primera petición sigue bloqueada, el estado es 'running'
  // y la canción actual es la primera.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const mid = getLyricsJobStatus();
  assert.equal(mid.status, 'running');
  assert.equal(mid.current, 'Canción');
  assert.equal(mid.total, 2);
  assert.equal(mid.processed, 0);
  assert.equal(isLyricsJobRunning(), true);
  release();
  const final = await promise;
  assert.equal(final.status, 'done');
  assert.equal(final.processed, 2);
  assert.equal(final.found, 2);
  assert.equal(final.current, null);
  assert.ok(final.startedAt);
  assert.ok(final.finishedAt);
  assert.ok(final.finishedAt >= final.startedAt);
  await fs.rm(dir, { recursive: true, force: true });
});

test('startLyricsJob rechaza una segunda ejecución mientras hay una en curso', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Lenta.mp3': '' });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetchImpl = async () => {
    await gate;
    return { ok: true, json: async () => ({ syncedLyrics: LRC }) };
  };
  const deps = {
    db: fakeDb([track({ path: path.join(dir, 'Lenta.mp3') })]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => 1,
  };
  const first = startLyricsJob(deps);
  assert.equal(first.started, true);
  assert.equal(first.status.status, 'running');
  // Segunda llamada mientras la primera sigue: no arranca.
  const second = startLyricsJob(deps);
  assert.equal(second.started, false);
  assert.equal(second.status.status, 'running');
  release();
  // Esperar a que el trabajo en segundo plano termine.
  for (let i = 0; i < 50 && isLyricsJobRunning(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(getLyricsJobStatus().status, 'done');
  assert.equal(getLyricsJobStatus().found, 1);
  assert.equal(await fs.readFile(path.join(dir, 'Lenta.lrc'), 'utf8'), LRC);
  // Ya terminado, se puede arrancar otro trabajo.
  const third = startLyricsJob(deps);
  assert.equal(third.started, true);
  for (let i = 0; i < 50 && isLyricsJobRunning(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(getLyricsJobStatus().status, 'done');
  await fs.rm(dir, { recursive: true, force: true });
});

test('un error de red en lrclib se cuenta como error y no rompe el trabajo', async () => {
  resetLyricsJobStatus();
  const dir = await makeMusicDir({ 'Falla.mp3': '', 'Ok.mp3': '' });
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) throw new Error('red caída');
    return { ok: true, json: async () => ({ syncedLyrics: LRC }) };
  };
  const status = await findMissingLyrics({
    db: fakeDb([
      track({ id: 1, path: path.join(dir, 'Falla.mp3') }),
      track({ id: 2, path: path.join(dir, 'Ok.mp3'), title: 'Ok' }),
    ]),
    fetchImpl,
    delayMs: 0,
    sleep: async () => {},
    scan: async () => 2,
  });
  assert.equal(status.status, 'done');
  assert.equal(status.errors, 1);
  assert.equal(status.found, 1);
  assert.equal(status.processed, 2);
  assert.equal(await fs.readFile(path.join(dir, 'Ok.lrc'), 'utf8'), LRC);
  await fs.rm(dir, { recursive: true, force: true });
});
