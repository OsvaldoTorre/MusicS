// Tests de la API de MusicS (node:test, sin dependencias extra).
// Levantan el servidor real en un puerto temporal, con base de datos
// y carpeta de música temporales. No tocan los datos reales.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 34567;
const BASE = `http://127.0.0.1:${PORT}`;

let tmp;
let dataDir;
let musicDir;
let server;
let adminCookie = '';
let userCookie = '';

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
  try { data = JSON.parse(text); } catch { /* respuestas sin JSON (416) */ }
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
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'musics-test-'));
  dataDir = path.join(tmp, 'data');
  musicDir = path.join(tmp, 'music');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(musicDir);
  // Un MP3 de prueba (no necesita ser audio válido: se inserta directo en la base).
  fs.writeFileSync(path.join(musicDir, 'prueba.mp3'), Buffer.alloc(100, 0));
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
});

after(() => {
  server?.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('salud del servidor', async () => {
  const r = await req('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
});

test('acceso sin sesión es 401', async () => {
  const r = await req('/api/tracks');
  assert.equal(r.status, 401);
});

test('login incorrecto es 401', async () => {
  const r = await req('/api/login', {
    method: 'POST',
    body: { username: 'admin', password: 'clave-mala' },
  });
  assert.equal(r.status, 401);
});

test('login correcto del admin y /api/me', async () => {
  const r = await req('/api/login', {
    method: 'POST',
    body: { username: 'admin', password: 'adminpass123' },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.role, 'admin');
  adminCookie = cookieFrom(r);
  assert.ok(adminCookie.startsWith('session='));

  const me = await req('/api/me', { cookie: adminCookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.username, 'admin');
});

test('crear usuario válido y su login funciona', async () => {
  const r = await req('/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: { username: 'usuario1', password: 'contrasena123', days: 30 },
  });
  assert.equal(r.status, 200);

  const login = await req('/api/login', {
    method: 'POST',
    body: { username: 'usuario1', password: 'contrasena123' },
  });
  assert.equal(login.status, 200);
  userCookie = cookieFrom(login);
});

test('crear usuario con datos inválidos es 400', async () => {
  const cases = [
    { username: 'usuario2', password: 'corta', days: 30 },
    { username: 'Usuario Malo!', password: 'contrasena123', days: 30 },
    { username: 'usuario3', password: 'contrasena123', days: -1 },
    { username: 'usuario4', password: 'contrasena123', days: 30, role: 'super' },
  ];
  for (const body of cases) {
    const r = await req('/api/admin/users', { method: 'POST', cookie: adminCookie, body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('usuario vencido no puede entrar (403)', async () => {
  await req('/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: { username: 'vencido', password: 'contrasena123', days: 30 },
  });
  const db = new Database(path.join(dataDir, 'app.db'));
  db.prepare('UPDATE users SET expires_at = ? WHERE username = ?')
    .run(Date.now() - 1000, 'vencido');
  db.close();

  const r = await req('/api/login', {
    method: 'POST',
    body: { username: 'vencido', password: 'contrasena123' },
  });
  assert.equal(r.status, 403);
  assert.equal(r.data.error, 'cuenta vencida');
});

test('la sesión vence en el servidor a los 30 días', async () => {
  const db = new Database(path.join(dataDir, 'app.db'));
  db.prepare('UPDATE sessions SET created_at = ? WHERE user_id = (SELECT id FROM users WHERE username = ?)')
    .run(Date.now() - 31 * 24 * 60 * 60 * 1000, 'usuario1');
  db.close();

  const r = await req('/api/me', { cookie: userCookie });
  assert.equal(r.status, 401);
});

test('streaming: archivo faltante es 404 y rango inválido es 416', async () => {
  const db = new Database(path.join(dataDir, 'app.db'));
  const missing = db.prepare(
    "INSERT INTO tracks (path, title) VALUES ('/no/existe/cancion.mp3', 'Faltante')",
  ).run().lastInsertRowid;
  // La canción de prueba ya puede estar en la base por el escaneo inicial.
  db.prepare('INSERT OR IGNORE INTO tracks (path, title) VALUES (?, ?)').run(
    path.join(musicDir, 'prueba.mp3'),
    'Prueba',
  );
  const real = db.prepare('SELECT id FROM tracks WHERE path = ?')
    .get(path.join(musicDir, 'prueba.mp3')).id;
  db.close();

  const notFound = await req(`/api/stream/${missing}`, { cookie: adminCookie });
  assert.equal(notFound.status, 404);

  const badRange = await fetch(`${BASE}/api/stream/${real}`, {
    headers: { Cookie: adminCookie, Range: 'bytes=9999-10000' },
  });
  assert.equal(badRange.status, 416);

  const okRange = await fetch(`${BASE}/api/stream/${real}`, {
    headers: { Cookie: adminCookie, Range: 'bytes=0-9' },
  });
  assert.equal(okRange.status, 206);
  assert.equal(okRange.headers.get('content-length'), '10');
});

// Último: el rate limiting. Los logins anteriores ya consumieron intentos
// de esta IP, así que basta con comprobar que tras varios intentos fallidos
// seguidos el servidor responde 429 en algún momento.
test('muchos logins fallidos terminan en 429', async () => {
  let saw429 = false;
  for (let i = 0; i < 10; i++) {
    const r = await req('/api/login', {
      method: 'POST',
      body: { username: 'admin', password: 'clave-mala' },
    });
    if (r.status === 429) { saw429 = true; break; }
  }
  assert.ok(saw429, 'se esperaba un 429 tras varios intentos fallidos');
});
