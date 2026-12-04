// Tests del endpoint de portada (/api/cover/:id) y de los campos nuevos
// genre y format en /api/tracks. Levantan el servidor real en un puerto
// temporal, con base de datos y carpeta de música temporales.
// No tocan los datos reales.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 34568;
const BASE = `http://127.0.0.1:${PORT}`;

let tmp;
let dataDir;
let musicDir;
let server;
let adminCookie = '';
let trackId;

// PNG 1x1 transparente, embebido como portada en el MP3 de prueba.
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// MP3 mínimo: solo etiqueta ID3v2.3 (título, artista, álbum, género,
// letra embebida USLT y portada APIC). Sin tramas de audio.
function textFrame(id, text) {
  const payload = Buffer.concat([Buffer.from([0x00]), Buffer.from(text, 'latin1')]);
  const header = Buffer.alloc(10);
  header.write(id, 0, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function buildTestMp3() {
  const apic = Buffer.concat([
    Buffer.from([0x00]),
    Buffer.from('image/png\0', 'latin1'),
    Buffer.from([0x03]),
    Buffer.from('\0', 'latin1'),
    PNG,
  ]);
  const apicHeader = Buffer.alloc(10);
  apicHeader.write('APIC', 0, 'ascii');
  apicHeader.writeUInt32BE(apic.length, 4);

  const uslt = Buffer.concat([
    Buffer.from([0x00]),
    Buffer.from('eng', 'latin1'),
    Buffer.from('\0', 'latin1'),
    Buffer.from('letra embebida', 'latin1'),
  ]);
  const usltHeader = Buffer.alloc(10);
  usltHeader.write('USLT', 0, 'ascii');
  usltHeader.writeUInt32BE(uslt.length, 4);

  const frames = Buffer.concat([
    textFrame('TIT2', 'Cancion de Prueba'),
    textFrame('TPE1', 'Artista Prueba'),
    textFrame('TALB', 'Album Prueba'),
    textFrame('TCON', 'Rock'),
    usltHeader, uslt,
    apicHeader, apic,
  ]);
  const size = frames.length;
  const header = Buffer.from([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f,
  ]);
  return Buffer.concat([header, frames]);
}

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
  try { data = JSON.parse(text); } catch { /* respuestas sin JSON */ }
  return { status: r.status, data, headers: r.headers, text };
}

function cookieFrom(res) {
  const setCookie = res.headers.get('set-cookie') || '';
  return setCookie.split(';')[0];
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

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'musics-cover-test-'));
  dataDir = path.join(tmp, 'data');
  musicDir = path.join(tmp, 'music');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(musicDir);
  fs.writeFileSync(path.join(musicDir, 'cancion.mp3'), buildTestMp3());
  // .lrc hermano: tiene prioridad sobre la letra embebida (USLT).
  fs.writeFileSync(path.join(musicDir, 'cancion.lrc'), '[00:01.00] letra del lrc\n');
  // MP3 sin portada (ceros): se inserta directo en la base, no se escanea.
  fs.writeFileSync(path.join(musicDir, 'sin-portada.mp3'), Buffer.alloc(100, 0));
  server = spawn('node', ['src/index.js'], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      MUSIC_DIR: musicDir,
      ADMIN_USER: 'admin',
      ADMIN_PASSWORD: 'adminpass123',
    },
    stdio: 'ignore',
  });
  await waitForHealth();

  const login = await req('/api/login', {
    method: 'POST',
    body: { username: 'admin', password: 'adminpass123' },
  });
  assert.equal(login.status, 200);
  adminCookie = cookieFrom(login);

  // Escaneo explícito: inserta la canción con portada (género Rock).
  // El MP3 de ceros también se inserta: music-metadata lo parsea sin
  // metadatos en vez de fallar, así que el escaneo cuenta 2.
  const scan = await req('/api/admin/scan', { method: 'POST', cookie: adminCookie });
  assert.equal(scan.status, 200);
  assert.equal(scan.data.tracks, 2);

  const tracks = await req('/api/tracks', { cookie: adminCookie });
  assert.equal(tracks.status, 200);
  assert.equal(tracks.data.length, 2);
  trackId = tracks.data.find((t) => t.title === 'Cancion de Prueba').id;
});

after(() => {
  server?.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('/api/tracks devuelve genre y format, sin exponer el path', async () => {
  const r = await req('/api/tracks', { cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.equal(r.data.length, 2);
  const track = r.data.find((t) => t.title === 'Cancion de Prueba');
  assert.equal(track.artist, 'Artista Prueba');
  assert.equal(track.album, 'Album Prueba');
  assert.equal(track.genre, 'Rock');
  assert.equal(track.format, 'MP3');
  assert.ok(!('path' in track), 'el path no debe exponerse en la lista');
  // El MP3 de ceros también está: sin género, pero con formato MP3.
  const sinPortada = r.data.find((t) => t.title === 'sin-portada');
  assert.equal(sinPortada.genre, null);
  assert.equal(sinPortada.format, 'MP3');
});

test('/api/tracks/:id incluye genre, format y la letra del .lrc', async () => {
  const r = await req(`/api/tracks/${trackId}`, { cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.equal(r.data.genre, 'Rock');
  assert.equal(r.data.format, 'MP3');
  // El .lrc hermano tiene prioridad sobre la letra embebida (USLT).
  assert.equal(r.data.lyrics, '[00:01.00] letra del lrc\n');
  assert.ok(!('path' in r.data), 'el path no debe exponerse en el detalle');
});

test('/api/cover/:id devuelve la portada embebida con su content-type', async () => {
  const r = await fetch(`${BASE}/api/cover/${trackId}`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await r.arrayBuffer());
  assert.deepEqual(bytes, PNG);
});

test('/api/cover/:id es 404 sin portada y para un track inexistente', async () => {
  // El MP3 de ceros ya lo insertó el escaneo: se busca su id en la base.
  const db = new Database(path.join(dataDir, 'app.db'));
  const noCover = db.prepare('SELECT id FROM tracks WHERE path = ?')
    .get(path.join(musicDir, 'sin-portada.mp3')).id;
  db.close();

  const r = await req(`/api/cover/${noCover}`, { cookie: adminCookie });
  assert.equal(r.status, 404);
  assert.equal(r.data.error, 'sin portada');

  const missing = await req('/api/cover/999999', { cookie: adminCookie });
  assert.equal(missing.status, 404);
  assert.equal(missing.data.error, 'no existe');
});

test('/api/cover/:id sin sesión es 401', async () => {
  const r = await req(`/api/cover/${trackId}`);
  assert.equal(r.status, 401);
});
