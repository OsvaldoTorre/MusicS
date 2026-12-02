import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { db } from './db.js';
import { scanLibrary } from './library.js';

const app = Fastify({ logger: true });
await app.register(cookie);

const normalize = (name) => String(name || '').trim().toLowerCase();

// Crea el administrador inicial desde variables de entorno (solo si no existe)
const { ADMIN_USER, ADMIN_PASSWORD } = process.env;
if (ADMIN_USER && ADMIN_PASSWORD && !db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
  db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
    .run(normalize(ADMIN_USER), bcrypt.hashSync(ADMIN_PASSWORD, 10), 'admin');
  app.log.info('Administrador inicial creado');
}

function currentUser(req) {
  const token = req.cookies.session;
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id, u.username, u.role, u.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);
  if (!row) return null;
  if (row.expires_at && row.expires_at < Date.now()) return null;
  return row;
}

async function requireAuth(req, reply) {
  const user = currentUser(req);
  if (!user) return reply.code(401).send({ error: 'no autorizado' });
  req.user = user;
}

async function requireAdmin(req, reply) {
  const user = currentUser(req);
  if (!user) return reply.code(401).send({ error: 'no autorizado' });
  if (user.role !== 'admin') return reply.code(403).send({ error: 'solo administradores' });
  req.user = user;
}

app.get('/api/health', async () => ({ ok: true }));

app.post('/api/login', async (req, reply) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(normalize(username));
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return reply.code(401).send({ error: 'credenciales inválidas' });
  }
  if (user.expires_at && user.expires_at < Date.now()) {
    return reply.code(403).send({ error: 'cuenta vencida' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
    .run(token, user.id, Date.now());
  reply.setCookie('session', token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30,
  });
  return { username: user.username, role: user.role };
});

app.post('/api/logout', async (req, reply) => {
  if (req.cookies.session) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.cookies.session);
  }
  reply.clearCookie('session', { path: '/' });
  return { ok: true };
});

app.get('/api/me', { preHandler: requireAuth }, async (req) => req.user);

// Admin: crear usuario con vencimiento (days = 0 significa sin vencimiento)
app.post('/api/admin/users', { preHandler: requireAdmin }, async (req, reply) => {
  const { username, password, days = 30, role = 'user' } = req.body || {};
  if (!username || !password) return reply.code(400).send({ error: 'faltan datos' });
  const name = normalize(username);
  const expires_at = days ? Date.now() + days * 86400000 : null;
  try {
    db.prepare('INSERT INTO users (username, password_hash, role, expires_at) VALUES (?, ?, ?, ?)')
      .run(name, bcrypt.hashSync(password, 10), role, expires_at);
  } catch {
    return reply.code(409).send({ error: 'el usuario ya existe' });
  }
  return { ok: true, username: name, expires_at };
});

app.post('/api/admin/scan', { preHandler: requireAdmin }, async () => ({
  tracks: await scanLibrary(),
}));

app.get('/api/tracks', { preHandler: requireAuth }, async () =>
  db.prepare('SELECT id, title, artist, album, duration FROM tracks ORDER BY artist, album, title').all()
);

app.get('/api/tracks/:id', { preHandler: requireAuth }, async (req, reply) => {
  const track = db.prepare('SELECT id, title, artist, album, duration, lyrics FROM tracks WHERE id = ?')
    .get(req.params.id);
  if (!track) return reply.code(404).send({ error: 'no existe' });
  return track;
});

// Streaming con soporte de range (permite adelantar la canción)
app.get('/api/stream/:id', { preHandler: requireAuth }, async (req, reply) => {
  const track = db.prepare('SELECT path FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return reply.code(404).send({ error: 'no existe' });

  const { size } = fs.statSync(track.path);
  reply.header('Accept-Ranges', 'bytes').type('audio/mpeg');

  const range = req.headers.range;
  if (range) {
    const [s, e] = range.replace(/bytes=/, '').split('-');
    const start = parseInt(s, 10);
    const end = e ? parseInt(e, 10) : size - 1;
    reply.code(206)
      .header('Content-Range', `bytes ${start}-${end}/${size}`)
      .header('Content-Length', end - start + 1);
    return reply.send(fs.createReadStream(track.path, { start, end }));
  }

  reply.header('Content-Length', size);
  return reply.send(fs.createReadStream(track.path));
});

// Admin: listar usuarios
app.get('/api/admin/users', { preHandler: requireAdmin }, async () =>
  db.prepare('SELECT id, username, role, expires_at FROM users ORDER BY id').all()
);

// Admin: extender vigencia (days) o dar de baja (expire: true)
app.patch('/api/admin/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return reply.code(404).send({ error: 'no existe' });

  const { days, expire } = req.body || {};
  if (expire) {
    db.prepare('UPDATE users SET expires_at = ? WHERE id = ?').run(Date.now() - 1, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return { ok: true, expires_at: Date.now() - 1 };
  }
  if (days !== undefined) {
    const base = Math.max(Date.now(), user.expires_at || 0);
    const expires_at = days ? base + days * 86400000 : null;
    db.prepare('UPDATE users SET expires_at = ? WHERE id = ?').run(expires_at, user.id);
    return { ok: true, expires_at };
  }
  return reply.code(400).send({ error: 'indica days o expire' });
});

// Admin: eliminar usuario (no puedes eliminarte a ti mismo)
app.delete('/api/admin/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return reply.code(400).send({ error: 'no puedes eliminar tu propia cuenta' });
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { ok: true };
});

const PORT = process.env.PORT || 3000;
await app.listen({ port: PORT, host: '0.0.0.0' });

// Escaneo inicial en segundo plano
scanLibrary().then((n) => app.log.info(`Biblioteca escaneada: ${n} canciones`));
