// Tests de las descargas en segundo plano (el arreglo del 504):
// el POST /api/admin/download responde 202 de inmediato y la descarga
// corre detrás (ver server/src/jobs.js), el estado se consulta por
// polling, el candado de "una descarga a la vez" se libera siempre y un
// fallo de spotdl sin archivos queda registrado con su error y sin
// carpetas vacías.
//
// Dos partes: pruebas unitarias de server/src/jobs.js con ejecutores
// falsos, y pruebas HTTP contra el servidor real (puerto 34570, base y
// carpeta de música temporales, yt-dlp/ffmpeg/spotdl falsos en el PATH
// como en requests.test.mjs). El yt-dlp falso tarda 3 s en "descargar":
// suficiente para probar que el POST no espera a la descarga.
//
// Para correr solo este archivo:
//   cd server && DATA_DIR=/tmp/musics-test-data node --test test/jobs.test.mjs

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  startDownloadJob,
  getDownloadJobStatus,
  isDownloadBusy,
  resetDownloadJobState,
} from '../src/jobs.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function okExecutor(result = { downloaded: ['Artista/Álbum/Canción.opus'], tracks: 1 }) {
  return async () => result;
}

// ---------- Unidad: server/src/jobs.js ----------

test('startDownloadJob responde de inmediato mientras la descarga lenta corre', async () => {
  resetDownloadJobState();
  let finished = false;
  const slow = async ({ onProgress }) => {
    onProgress({ total: 1, done: 0, current: 'Canción lenta' });
    await sleep(150);
    finished = true;
    return { downloaded: ['Artista/Álbum/Canción lenta.opus'], tracks: 1 };
  };
  const { job, done } = startDownloadJob({ kind: 'url', label: 'https://example.com/lenta', tool: 'yt-dlp', execute: slow });
  // El trabajo ya arrancó pero la descarga todavía no terminó.
  assert.equal(finished, false);
  assert.equal(job.status, 'running');
  assert.equal(job.label, 'https://example.com/lenta');
  assert.equal(isDownloadBusy(), true);
  // El estado refleja el avance que reportó el ejecutor.
  const running = getDownloadJobStatus();
  assert.equal(running.status, 'running');
  assert.equal(running.total, 1);
  assert.equal(running.current, 'Canción lenta');
  const final = await done;
  assert.equal(finished, true);
  assert.equal(final.status, 'done');
  assert.deepEqual(final.downloaded, ['Artista/Álbum/Canción lenta.opus']);
  assert.equal(final.tracks, 1);
  assert.equal(isDownloadBusy(), false);
  resetDownloadJobState();
});

test('el progreso se refleja en el estado (total, hechas, actual, guardadas)', async () => {
  resetDownloadJobState();
  const { done } = startDownloadJob({
    kind: 'url',
    label: 'playlist',
    tool: 'yt-dlp',
    execute: async ({ onProgress }) => {
      onProgress({ total: 2, done: 0, current: null });
      await sleep(20);
      onProgress({ total: 2, done: 1, current: 'Primera', downloaded: 'A/B/Primera.opus' });
      await sleep(20);
      onProgress({ total: 2, done: 2, current: 'Segunda', downloaded: 'A/B/Segunda.opus' });
      return { downloaded: ['A/B/Primera.opus', 'A/B/Segunda.opus'], tracks: 2 };
    },
  });
  await sleep(30);
  const mid = getDownloadJobStatus();
  assert.equal(mid.status, 'running');
  assert.equal(mid.total, 2);
  assert.equal(mid.done, 1);
  assert.equal(mid.current, 'Primera');
  assert.deepEqual(mid.downloaded, ['A/B/Primera.opus']);
  const final = await done;
  assert.equal(final.status, 'done');
  assert.equal(final.done, 2);
  assert.deepEqual(final.downloaded, ['A/B/Primera.opus', 'A/B/Segunda.opus']);
  resetDownloadJobState();
});

test('el candado se libera tras un fallo y se puede arrancar otra descarga', async () => {
  resetDownloadJobState();
  const failing = async () => {
    await sleep(20);
    throw new Error('spotdl murió a mitad de camino');
  };
  const { done } = startDownloadJob({ kind: 'url', label: 'la que falla', tool: 'spotdl', execute: failing });
  const final = await done;
  assert.equal(final.status, 'failed');
  assert.match(final.error, /spotdl murió a mitad de camino/);
  assert.equal(isDownloadBusy(), false);
  // El candado quedó libre: otra descarga puede arrancar.
  const next = startDownloadJob({ kind: 'url', label: 'la siguiente', tool: 'yt-dlp', execute: okExecutor() });
  assert.equal(next.job.status, 'running');
  assert.equal((await next.done).status, 'done');
  resetDownloadJobState();
});

test('segundo trabajo mientras corre uno da 409 y nombra al que está en curso', async () => {
  resetDownloadJobState();
  const slow = async () => {
    await sleep(150);
    return { downloaded: ['A/B/Primera.opus'], tracks: 1 };
  };
  const first = startDownloadJob({ kind: 'url', label: 'https://example.com/primera', tool: 'yt-dlp', execute: slow });
  assert.throws(
    () => startDownloadJob({ kind: 'url', label: 'https://example.com/segunda', tool: 'yt-dlp', execute: okExecutor() }),
    (err) => {
      assert.equal(err.statusCode, 409);
      assert.match(err.message, /ya hay una descarga en curso/);
      assert.match(err.message, /primera/);
      assert.equal(err.job.status, 'running');
      assert.equal(err.job.label, 'https://example.com/primera');
      return true;
    },
  );
  assert.equal((await first.done).status, 'done');
  resetDownloadJobState();
});

test('una descarga que termina sin guardar nada queda failed con mensaje claro', async () => {
  resetDownloadJobState();
  const empty = async () => ({ downloaded: [], tracks: 0 });
  const { done } = startDownloadJob({ kind: 'url', label: 'la vacía', tool: 'spotdl', execute: empty });
  const final = await done;
  assert.equal(final.status, 'failed');
  assert.match(final.error, /no se guardó ninguna canción/);
  assert.equal(isDownloadBusy(), false);
  resetDownloadJobState();
});

test('sin trabajo previo el estado es idle y reset lo deja idle', async () => {
  resetDownloadJobState();
  const idle = getDownloadJobStatus();
  assert.equal(idle.status, 'idle');
  assert.equal(idle.id, null);
  const { done } = startDownloadJob({ kind: 'url', label: 'una', tool: 'yt-dlp', execute: okExecutor() });
  assert.equal((await done).status, 'done');
  resetDownloadJobState();
  assert.equal(getDownloadJobStatus().status, 'idle');
});

// ---------- HTTP: servidor real con herramientas falsas ----------

const PORT = 34570;
const BASE = `http://127.0.0.1:${PORT}`;
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let tmp;
let dataDir;
let musicDir;
let server;
let adminCookie;
let userCookie;

async function req(p, { method = 'GET', cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* cuerpo no JSON */ }
  return { status: r.status, data, headers: r.headers };
}

async function login(username, password) {
  const r = await req('/api/login', { method: 'POST', body: { username, password } });
  assert.equal(r.status, 200, 'login ' + username + ': ' + JSON.stringify(r.data));
  return r.headers.get('set-cookie').split(';')[0];
}

async function waitForHealth() {
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch { /* todavía no levanta */ }
    if (Date.now() > deadline) throw new Error('el servidor no levantó en 15 s');
    await sleep(200);
  }
}

// Espera a que el trabajo de descarga llegue a `status` (done/failed).
async function waitForJob(status, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const r = await req('/api/admin/download/status', { cookie: adminCookie });
    assert.equal(r.status, 200, 'status de descarga: ' + r.status);
    if (r.data.status === status) return r.data;
    if (r.data.status === 'failed' && status === 'done') {
      throw new Error('el trabajo falló antes de terminar: ' + r.data.error);
    }
    if (Date.now() > deadline) throw new Error('el trabajo no llegó a ' + status + ': ' + JSON.stringify(r.data));
    await sleep(250);
  }
}

async function waitForRequest(id, status, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const r = await req('/api/admin/download-requests', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const row = r.data.find((x) => x.id === id);
    assert.ok(row, 'la solicitud ' + id + ' debe existir');
    if (row.status === status) return row;
    if (Date.now() > deadline) throw new Error('la solicitud ' + id + ' no llegó a ' + status + ': ' + JSON.stringify(row));
    await sleep(250);
  }
}

async function opusFiles() {
  const found = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.opus')) found.push(full);
    }
  }
  await walk(musicDir);
  return found.sort();
}

// Directorios vacíos bajo la carpeta de música (no debe quedar ninguno
// tras un fallo: ni de artista ni de álbum).
async function emptyDirs() {
  const found = [];
  async function walk(dir) {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    const subdirs = entries.filter((e) => e.isDirectory());
    for (const sub of subdirs) await walk(path.join(dir, sub.name));
    if (dir !== musicDir && entries.length === 0) found.push(dir);
  }
  await walk(musicDir);
  return found.sort();
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'musics-jobs-test-'));
  dataDir = path.join(tmp, 'data');
  musicDir = path.join(tmp, 'music');
  const binDir = path.join(tmp, 'bin');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(musicDir);
  fs.mkdirSync(binDir);

  // yt-dlp falso: --dump-json devuelve metadatos fijos y la descarga
  // tarda 3 s (lenta, como una real) antes de crear el .opus. El
  // archivo es un Opus real (tono senoidal con el ffmpeg de verdad por
  // ruta absoluta, porque el PATH trae el falso primero): así el
  // escaneo lo lee y aparece en /api/tracks.
  const fakeYtDlp = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const args = process.argv.slice(2);
(async () => {
  if (args.includes('--version')) { console.log('2024.01.01'); return; }
  if (args.includes('--dump-json')) {
    console.log(JSON.stringify({ title: 'Canción lenta', uploader: 'Artista lento', album: 'Álbum lento', id: 'lenta123', webpage_url: 'https://www.youtube.com/watch?v=lenta123' }));
    return;
  }
  const o = args.indexOf('-o');
  if (o !== -1) {
    const out = args[o + 1];
    await new Promise((r) => setTimeout(r, 3000));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    try {
      execFileSync('/usr/bin/ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'libopus', '-b:a', '192k', out + '.opus'], { stdio: 'ignore' });
    } catch {
      fs.writeFileSync(out + '.opus', '');
    }
    return;
  }
  console.error('args no esperados: ' + args.join(' '));
  process.exit(1);
})();
`;
  const fakeFfmpeg = `#!/usr/bin/env node
console.log('ffmpeg version 6.0');
`;
  // spotdl falso: `save` devuelve una canción y `download` sale bien
  // pero NO deja ningún archivo: el fallo silencioso del servidor.
  const fakeSpotdl = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('spotdl 4.6.0'); process.exit(0); }
if (args[0] === 'save') {
  console.log(JSON.stringify([{ name: 'Tema que falla', url: 'https://www.youtube.com/watch?v=falla123' }]));
  process.exit(0);
}
if (args[0] === 'download') { process.exit(0); }
console.error('args no esperados: ' + args.join(' '));
process.exit(1);
`;
  fs.writeFileSync(path.join(binDir, 'yt-dlp'), fakeYtDlp, { mode: 0o755 });
  fs.writeFileSync(path.join(binDir, 'ffmpeg'), fakeFfmpeg, { mode: 0o755 });
  fs.writeFileSync(path.join(binDir, 'spotdl'), fakeSpotdl, { mode: 0o755 });

  server = spawn(process.execPath, ['src/index.js'], {
    cwd: serverDir,
    env: {
      ...process.env,
      PATH: binDir + path.delimiter + process.env.PATH,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      MUSIC_DIR: musicDir,
      ADMIN_USER: 'admin',
      ADMIN_PASSWORD: 'adminpass123',
    },
    stdio: 'ignore',
  });
  await waitForHealth();

  adminCookie = await login('admin', 'adminpass123');
  const created = await req('/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: { username: 'usuario1', password: 'contrasena123', days: 30 },
  });
  assert.equal(created.status, 200, 'crear usuario1');
  userCookie = await login('usuario1', 'contrasena123');
});

after(() => {
  server?.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('POST /api/admin/download responde 202 en menos de 2 s aunque la descarga tarde 3 s', async () => {
  const started = Date.now();
  const r = await req('/api/admin/download', {
    method: 'POST',
    cookie: adminCookie,
    body: { url: 'https://www.youtube.com/watch?v=lenta123', tool: 'yt-dlp' },
  });
  const elapsedMs = Date.now() - started;
  assert.equal(r.status, 202, 'se esperaba 202, no esperar a la descarga: ' + JSON.stringify(r.data));
  assert.ok(elapsedMs < 2000, 'el POST debe responder en menos de 2 s, tardó ' + elapsedMs + ' ms');
  assert.equal(r.data.job.status, 'running');
  assert.equal(r.data.job.tool, 'yt-dlp');

  // Mientras corre, el estado muestra el trabajo en curso.
  const mid = await req('/api/admin/download/status', { cookie: adminCookie });
  assert.equal(mid.status, 200);
  assert.equal(mid.data.status, 'running');
  assert.equal(mid.data.label, 'https://www.youtube.com/watch?v=lenta123');
  assert.ok(mid.data.startedAt, 'el estado muestra desde cuándo corre');

  // El mismo estado lo ve un usuario común (para el auto-refresco de
  // la biblioteca), pero un invitado sin sesión no.
  const asUser = await req('/api/downloads/status', { cookie: userCookie });
  assert.equal(asUser.status, 200);
  assert.equal(asUser.data.id, mid.data.id);
  assert.equal(asUser.data.status, 'running');
  const noSession = await req('/api/downloads/status');
  assert.equal(noSession.status, 401);

  const final = await waitForJob('done');
  assert.equal(final.status, 'done');
  assert.equal(final.downloaded.length, 1);
  assert.ok(final.downloaded[0].endsWith('Canción lenta.opus'), final.downloaded[0]);
  assert.equal(final.tracks, 1);

  // La canción quedó en disco y aparece en /api/tracks (la app la
  // muestra sin recargar).
  const files = await opusFiles();
  assert.ok(files.some((f) => f.endsWith(path.join('Artista lento', 'Álbum lento', 'Canción lenta.opus'))), files.join(', '));
  const tracks = await req('/api/tracks', { cookie: userCookie });
  assert.equal(tracks.status, 200);
  assert.ok(tracks.data.some((t) => t.title === 'Canción lenta'), 'la canción nueva debe estar en la biblioteca');
});

test('segunda descarga mientras corre una da 409 con el trabajo en curso', async () => {
  const first = await req('/api/admin/download', {
    method: 'POST',
    cookie: adminCookie,
    body: { url: 'https://www.youtube.com/watch?v=lenta123', tool: 'yt-dlp' },
  });
  assert.equal(first.status, 202);
  const second = await req('/api/admin/download', {
    method: 'POST',
    cookie: adminCookie,
    body: { url: 'https://www.youtube.com/watch?v=otra123', tool: 'yt-dlp' },
  });
  assert.equal(second.status, 409);
  assert.match(second.data.error, /ya hay una descarga en curso/);
  assert.match(second.data.error, /lenta123/);
  assert.equal(second.data.job.status, 'running');
  // La primera sigue su curso y termina bien.
  const final = await waitForJob('done');
  assert.equal(final.status, 'done');
  assert.ok(final.downloaded[0].endsWith('Canción lenta (2).opus'), final.downloaded[0]);
});

test('aprobar una solicitud mientras hay otra descarga da 409 y sigue pendiente', async () => {
  const first = await req('/api/admin/download', {
    method: 'POST',
    cookie: adminCookie,
    body: { url: 'https://www.youtube.com/watch?v=lenta123', tool: 'yt-dlp' },
  });
  assert.equal(first.status, 202);
  const created = await req('/api/download-requests', {
    method: 'POST',
    cookie: userCookie,
    body: { query: 'Artista lento - Canción lenta', tool: 'yt-dlp' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'pending');
  // Aprobar ahora: 409 y la solicitud SIGUE pendiente (no se pierde).
  const denied = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(denied.status, 409);
  assert.match(denied.data.error, /ya hay una descarga en curso/);
  const still = await req('/api/admin/download-requests', { cookie: adminCookie });
  assert.equal(still.data.find((x) => x.id === created.data.id).status, 'pending');
  // Cuando termina la descarga en curso, la aprobación sí funciona y
  // la solicitud se descarga en segundo plano.
  await waitForJob('done');
  const approved = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.status, 'approved');
  const done = await waitForRequest(created.data.id, 'done');
  assert.equal(done.status, 'done');
  assert.equal(done.error, null);
});

test('un fallo de spotdl sin archivos queda failed con error y sin carpetas vacías', async () => {
  const created = await req('/api/download-requests', {
    method: 'POST',
    cookie: userCookie,
    body: { query: 'Artista Falso - Tema que falla', tool: 'spotdl' },
  });
  assert.equal(created.status, 201);
  const approved = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(approved.status, 200);
  // El trabajo termina en failed con el mensaje real (no un 504).
  const job = await waitForJob('failed');
  assert.equal(job.status, 'failed');
  assert.match(job.error, /no se guardó ninguna canción/);
  // La solicitud también queda failed con el mismo error.
  const row = await waitForRequest(created.data.id, 'failed');
  assert.equal(row.status, 'failed');
  assert.match(row.error, /no se guardó ninguna canción/);
  // No quedó ningún archivo nuevo ni carpetas vacías de artista/álbum.
  const files = await opusFiles();
  assert.ok(!files.some((f) => f.includes('Tema que falla')), files.join(', '));
  assert.deepEqual(await emptyDirs(), []);
  // El candado se liberó tras el fallo: otra descarga puede arrancar
  // (si el candado siguiera tomado, este POST daría 409).
  const next = await req('/api/admin/download', {
    method: 'POST',
    cookie: adminCookie,
    body: { url: 'https://www.youtube.com/watch?v=lenta123', tool: 'yt-dlp' },
  });
  assert.equal(next.status, 202);
  await waitForJob('done');
});
