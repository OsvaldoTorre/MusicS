// Tests del flujo "canción no encontrada -> pedir descarga -> aprobación
// del admin" (server/src/requests.js, downloadByQuery y los endpoints de
// server/src/index.js). Sin descargas reales:
// - downloadByQuery se prueba con un ejecutor falso (run inyectado).
// - Los endpoints se prueban contra el servidor real en un puerto
//   temporal, con base y carpeta de música temporales y con un `yt-dlp`
//   y un `ffmpeg` falsos en el PATH (scripts que simulan la búsqueda y
//   crean el .opus). No se toca la instalación real ni sus datos.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadByQuery, isDownloadBusy } from '../src/download.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 34569;
const BASE = `http://127.0.0.1:${PORT}`;

/* ---------- downloadByQuery con ejecutor falso ---------- */

// Ejecutor falso que simula yt-dlp para una búsqueda por texto:
// --dump-json con `ytsearch1:<query>` devuelve un resultado fijo y la
// descarga crea el .opus en la ruta -o.
function fakeYtSearchRun() {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args.includes('--version') || args.includes('-version')) {
      return { stdout: 'ok', stderr: '' };
    }
    if (args.includes('--dump-json')) {
      assert.ok(
        args.some((a) => String(a).startsWith('ytsearch1:')),
        'la búsqueda de yt-dlp debe usar ytsearch1:<query>',
      );
      return {
        stdout: JSON.stringify({
          title: 'Canción de prueba',
          uploader: 'Artista de prueba',
          album: 'Álbum de prueba',
          id: 'abc123',
          webpage_url: 'https://www.youtube.com/watch?v=abc123',
        }),
        stderr: '',
      };
    }
    const outPath = args[args.indexOf('-o') + 1];
    await fs.promises.mkdir(path.dirname(outPath), { recursive: true });
    await fs.promises.writeFile(`${outPath}.opus`, '');
    return { stdout: '', stderr: '' };
  };
  return { run, calls };
}

// Ejecutor falso que simula spotdl para una búsqueda por texto:
// `spotdl download <query>` crea el .opus en el staging según la
// plantilla --output (spotdl resuelve el texto buscándolo en Spotify).
// Como spotdl/yt-dlp en la vida real, agrega la extensión `.opus` a la
// plantilla (la plantilla no debe llevarla).
function fakeSpotdlSearchRun() {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args.includes('--version') || args.includes('-version')) {
      return { stdout: 'ok', stderr: '' };
    }
    if (args[0] === 'download') {
      const template = args[args.indexOf('--output') + 1];
      const outPath = `${template
        .replace('{artist}', 'Artista Spot')
        .replace('{album}', 'Álbum Spot')
        .replace('{title}', 'Tema Spot')}.opus`;
      await fs.promises.mkdir(path.dirname(outPath), { recursive: true });
      await fs.promises.writeFile(outPath, '');
      return { stdout: '', stderr: '' };
    }
    throw new Error('comando inesperado: ' + [cmd, ...args].join(' '));
  };
  return { run, calls };
}

// Lee los metadatos como lo haría music-metadata sobre un archivo del
// staging: del path Artista/Álbum/Canción.opus.
async function fakeParseFile(file) {
  const parts = file.split(path.sep);
  return {
    common: {
      artist: parts.at(-3),
      album: parts.at(-2),
      title: path.basename(file, '.opus'),
    },
  };
}

async function makeTmpDir(prefix) {
  return fs.promises.mkdtemp(path.join(os.tmpdir(), prefix));
}

test('downloadByQuery con yt-dlp busca con ytsearch1: y descarga el primer resultado', async () => {
  const tmp = await makeTmpDir('musics-requests-');
  const { run, calls } = fakeYtSearchRun();
  const result = await downloadByQuery('Artista de prueba - Canción de prueba', 'yt-dlp', {
    run,
    musicDir: tmp,
    scan: async () => 1,
  });
  assert.equal(result.tool, 'yt-dlp');
  assert.deepEqual(result.downloaded, ['Artista de prueba/Álbum de prueba/Canción de prueba.opus']);
  assert.equal(result.tracks, 1);
  const search = calls.find((c) => c.includes('--dump-json'));
  assert.equal(search.at(-1), 'ytsearch1:Artista de prueba - Canción de prueba');
  const stat = await fs.promises.stat(path.join(tmp, 'Artista de prueba', 'Álbum de prueba', 'Canción de prueba.opus'));
  assert.equal(stat.isFile(), true);
  assert.equal(isDownloadBusy(), false);
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

test('downloadByQuery con spotdl pasa el texto directo a spotdl download', async () => {
  const tmp = await makeTmpDir('musics-requests-');
  const { run, calls } = fakeSpotdlSearchRun();
  const result = await downloadByQuery('Artista Spot - Tema Spot', 'spotdl', {
    run,
    musicDir: tmp,
    scan: async () => 1,
    parseFile: fakeParseFile,
  });
  assert.equal(result.tool, 'spotdl');
  assert.deepEqual(result.downloaded, ['Artista Spot/Álbum Spot/Tema Spot.opus']);
  const dl = calls.find((c) => c[1] === 'download');
  assert.equal(dl[2], 'Artista Spot - Tema Spot');
  assert.ok(dl.includes('--format') && dl.includes('opus'));
  assert.ok(dl.includes('--bitrate') && dl.includes('192k'));
  assert.equal(isDownloadBusy(), false);
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

test('downloadByQuery sin tool usa yt-dlp', async () => {
  const tmp = await makeTmpDir('musics-requests-');
  const { run, calls } = fakeYtSearchRun();
  const result = await downloadByQuery('Algo para buscar', undefined, {
    run,
    musicDir: tmp,
    scan: async () => 1,
  });
  assert.equal(result.tool, 'yt-dlp');
  assert.ok(calls.some((c) => c[0] === 'yt-dlp'));
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

test('downloadByQuery rechaza búsqueda vacía, demasiado larga o tool inválido (400)', async () => {
  let calls = 0;
  const run = async () => { calls += 1; return { stdout: '', stderr: '' }; };
  for (const [query, tool] of [
    ['', 'yt-dlp'],
    ['   ', 'yt-dlp'],
    [null, 'yt-dlp'],
    ['x'.repeat(201), 'yt-dlp'],
    ['Algo', 'otra'],
  ]) {
    await assert.rejects(
      downloadByQuery(query, tool, { run }),
      (err) => err.statusCode === 400,
      JSON.stringify({ query, tool }),
    );
  }
  assert.equal(calls, 0);
  assert.equal(isDownloadBusy(), false);
});

/* ---------- Endpoints HTTP contra el servidor real ---------- */

let tmp;
let dataDir;
let musicDir;
let binDir;
let server;
let adminCookie = '';
let userCookie = '';
let user2Cookie = '';

async function req(p, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(BASE + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* sin JSON */ }
  return { status: r.status, data };
}

function cookieFrom(res) {
  return (res.headers.get('set-cookie') || '').split(';')[0];
}

async function login(username, password) {
  const r = await fetch(`${BASE}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(r.status, 200, `login de ${username}`);
  return cookieFrom(r);
}

async function waitForHealth() {
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* todavía no levanta */ }
    if (Date.now() > deadline) throw new Error('el servidor no levantó a tiempo');
    await new Promise((r) => setTimeout(r, 200));
  }
}

// Espera a que una solicitud llegue a un estado (la descarga corre en
// segundo plano tras aprobar). Consulta como admin.
async function waitForStatus(id, status, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const r = await req('/api/admin/download-requests', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const found = r.data.find((x) => x.id === id);
    assert.ok(found, 'la solicitud ' + id + ' debe existir');
    if (found.status === status) return found;
    if (Date.now() > deadline) {
      throw new Error(`la solicitud ${id} no llegó a ${status} (quedó en ${found.status})`);
    }
    await new Promise((r) => setTimeout(r, 200));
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
      else if (entry.name.toLowerCase().endsWith('.opus')) found.push(full);
    }
  }
  await walk(musicDir);
  return found.sort();
}

async function createAsUser(query, tool = 'yt-dlp', cookie = userCookie) {
  return req('/api/download-requests', {
    method: 'POST',
    cookie,
    body: { query, tool },
  });
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'musics-requests-test-'));
  dataDir = path.join(tmp, 'data');
  musicDir = path.join(tmp, 'music');
  binDir = path.join(tmp, 'bin');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(musicDir);
  fs.mkdirSync(binDir);

  // yt-dlp y ffmpeg falsos: simulan la búsqueda y crean el .opus.
  // El servidor los encuentra por el PATH, sin tocar los reales.
  const fakeYtDlp = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2024.01.01'); process.exit(0); }
if (args.includes('--dump-json')) {
  console.log(JSON.stringify({ title: 'Canción de prueba', uploader: 'Artista de prueba', album: 'Álbum de prueba', id: 'abc123', webpage_url: 'https://www.youtube.com/watch?v=abc123' }));
  process.exit(0);
}
const o = args.indexOf('-o');
if (o !== -1) {
  const out = args[o + 1];
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out + '.opus', '');
  process.exit(0);
}
console.error('args no esperados: ' + args.join(' '));
process.exit(1);
`;
  const fakeFfmpeg = `#!/usr/bin/env node
console.log('ffmpeg version 6.0');
`;
  fs.writeFileSync(path.join(binDir, 'yt-dlp'), fakeYtDlp, { mode: 0o755 });
  fs.writeFileSync(path.join(binDir, 'ffmpeg'), fakeFfmpeg, { mode: 0o755 });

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
  for (const username of ['usuario1', 'usuario2']) {
    const r = await req('/api/admin/users', {
      method: 'POST',
      cookie: adminCookie,
      body: { username, password: 'contrasena123', days: 30 },
    });
    assert.equal(r.status, 200, 'crear ' + username);
  }
  userCookie = await login('usuario1', 'contrasena123');
  user2Cookie = await login('usuario2', 'contrasena123');
});

after(() => {
  server?.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('crear solicitud como usuario común queda pending y no descarga nada', async () => {
  const before = await opusFiles();
  const r = await createAsUser('Artista de prueba - Canción de prueba');
  assert.equal(r.status, 201);
  assert.equal(r.data.status, 'pending');
  assert.equal(r.data.query, 'Artista de prueba - Canción de prueba');
  assert.equal(r.data.tool, 'yt-dlp');
  assert.equal(r.data.username, 'usuario1');
  // Sin descargas: la carpeta de música sigue igual (el admin todavía
  // no aprobó nada).
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(await opusFiles(), before);
});

test('query vacía, demasiado larga o tool inválido da 400', async () => {
  for (const body of [
    { query: '', tool: 'yt-dlp' },
    { query: '   ', tool: 'yt-dlp' },
    { query: 'x'.repeat(201), tool: 'yt-dlp' },
    { query: 'Algo', tool: 'otra' },
    { tool: 'yt-dlp' },
  ]) {
    const r = await req('/api/download-requests', { method: 'POST', cookie: userCookie, body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('sin sesión no se pueden crear ni listar solicitudes (401)', async () => {
  const post = await req('/api/download-requests', {
    method: 'POST',
    body: { query: 'Algo', tool: 'yt-dlp' },
  });
  assert.equal(post.status, 401);
  const get = await req('/api/download-requests');
  assert.equal(get.status, 401);
});

test('un usuario común no ve las solicitudes de otros', async () => {
  const other = await createAsUser('Otra canción - Otro artista', 'yt-dlp', user2Cookie);
  assert.equal(other.status, 201);
  const mine = await req('/api/download-requests', { cookie: userCookie });
  assert.equal(mine.status, 200);
  assert.ok(mine.data.length >= 1);
  assert.ok(mine.data.every((x) => x.username === 'usuario1'));
  assert.ok(!mine.data.some((x) => x.id === other.data.id));
  const all = await req('/api/admin/download-requests', { cookie: adminCookie });
  assert.equal(all.status, 200);
  assert.ok(all.data.some((x) => x.id === other.data.id));
});

test('crear solicitud como admin se aprueba y descarga en segundo plano', async () => {
  const r = await req('/api/download-requests', {
    method: 'POST',
    cookie: adminCookie,
    body: { query: 'Artista de prueba - Canción de prueba', tool: 'yt-dlp' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.status, 'approved');
  const done = await waitForStatus(r.data.id, 'done');
  assert.equal(done.status, 'done');
  assert.equal(done.error, null);
  const files = await opusFiles();
  assert.ok(
    files.some((f) => f.endsWith(path.join('Artista de prueba', 'Álbum de prueba', 'Canción de prueba.opus'))),
    'se esperaba el .opus descargado: ' + files.join(', '),
  );
});

test('aprobar una pendiente ejecuta la descarga', async () => {
  const created = await createAsUser('Artista de prueba - Canción de prueba');
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'pending');
  const approved = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.status, 'approved');
  const done = await waitForStatus(created.data.id, 'done');
  assert.equal(done.status, 'done');
  // Mismo título que la descarga anterior: el archivo no se pisa, se
  // guarda con sufijo (2).
  const files = await opusFiles();
  assert.ok(
    files.some((f) => f.endsWith('Canción de prueba (2).opus')),
    'se esperaba el segundo .opus: ' + files.join(', '),
  );
});

test('rechazar no descarga nada', async () => {
  const before = await opusFiles();
  const created = await createAsUser('Tema que no quiero - Alguien');
  assert.equal(created.status, 201);
  const rejected = await req(`/api/admin/download-requests/${created.data.id}/reject`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.data.status, 'rejected');
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(await opusFiles(), before);
});

test('aprobar dos veces da error (409) y rechazar una decidida también', async () => {
  const created = await createAsUser('Doble aprobación - Artista');
  assert.equal(created.status, 201);
  const first = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(first.status, 200);
  const second = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(second.status, 409);
  const reject = await req(`/api/admin/download-requests/${created.data.id}/reject`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(reject.status, 409);
  // La primera aprobación sigue su curso hasta terminar.
  await waitForStatus(created.data.id, 'done');
});

test('aprobar o rechazar una solicitud inexistente da 404', async () => {
  const approve = await req('/api/admin/download-requests/999999/approve', {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(approve.status, 404);
  const reject = await req('/api/admin/download-requests/999999/reject', {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(reject.status, 404);
});

test('un usuario común no puede aprobar ni rechazar (403)', async () => {
  const created = await createAsUser('Sin permiso - Artista');
  assert.equal(created.status, 201);
  const approve = await req(`/api/admin/download-requests/${created.data.id}/approve`, {
    method: 'POST',
    cookie: userCookie,
  });
  assert.equal(approve.status, 403);
  const reject = await req(`/api/admin/download-requests/${created.data.id}/reject`, {
    method: 'POST',
    cookie: userCookie,
  });
  assert.equal(reject.status, 403);
  // Sigue pendiente: el admin la rechaza para no dejar descargas
  // colgadas al final de la suite.
  const adminReject = await req(`/api/admin/download-requests/${created.data.id}/reject`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(adminReject.status, 200);
});

test('el admin ve todas las solicitudes con las pendientes primero', async () => {
  const pending = await createAsUser('Pendiente al final - Artista');
  assert.equal(pending.status, 201);
  const r = await req('/api/admin/download-requests', { cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.ok(r.data.length >= 2);
  assert.equal(r.data[0].status, 'pending');
  assert.ok(r.data.some((x) => x.id === pending.data.id));
  // Limpieza: se rechaza la pendiente que dejó este test.
  const rejected = await req(`/api/admin/download-requests/${pending.data.id}/reject`, {
    method: 'POST',
    cookie: adminCookie,
  });
  assert.equal(rejected.status, 200);
});
