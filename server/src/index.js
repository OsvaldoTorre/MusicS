import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { db } from './db.js';
import { scanLibrary } from './library.js';
import { mimeTypeForFile } from './formats.js';

const app = Fastify({ logger: true });
await app.register(cookie);
// Rate limiting solo donde se configura por ruta (ver POST /api/login).
await app.register(rateLimit, { global: false });

const normalize = (name) => String(name || '').trim().toLowerCase();

// Las sesiones duran 30 días, también en el servidor (no solo en la cookie).
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function pruneExpiredSessions() {
  try {
    db.prepare('DELETE FROM sessions WHERE created_at < ?')
      .run(Date.now() - SESSION_TTL_MS);
  } catch (err) {
    app.log.error({ err }, 'No se pudieron limpiar las sesiones vencidas');
  }
}
pruneExpiredSessions();
setInterval(pruneExpiredSessions, 60 * 60 * 1000).unref();

// La cookie solo lleva `secure` cuando la app se sirve por HTTPS.
// COOKIE_SECURE=true debe acompañar siempre a una configuración TLS
// (ver README, sección "Seguridad"). En HTTP local queda en false
// para que el login siga funcionando en la red local.
function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
    secure: process.env.COOKIE_SECURE === 'true',
  };
}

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
    SELECT u.id, u.username, u.role, u.expires_at, s.created_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);
  if (!row) return null;
  // La sesión vence en el servidor a los 30 días, aunque la cookie siga viva.
  if (row.created_at + SESSION_TTL_MS < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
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

// Validación de los datos de un usuario nuevo (también la usa el admin).
// Devuelve el mensaje de error o null si todo es válido.
function validateNewUser({ username, password, days, role }) {
  const name = normalize(username);
  if (!/^[a-z0-9_-]{3,32}$/.test(name)) {
    return 'el usuario debe tener entre 3 y 32 caracteres: solo minúsculas, números, guion y guion bajo';
  }
  if (typeof password !== 'string' || password.length < 8) {
    return 'la contraseña debe tener al menos 8 caracteres';
  }
  if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > 3650)) {
    return 'days debe ser un entero entre 0 y 3650 (0 = sin vencimiento)';
  }
  if (role !== undefined && role !== 'user' && role !== 'admin') {
    return "role debe ser 'user' o 'admin'";
  }
  return null;
}

app.get('/api/health', async () => ({ ok: true }));

// Sin límite de intentos, cualquiera puede probar contraseñas sin freno:
// 5 intentos por IP cada 15 minutos.
app.post('/api/login', {
  config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
}, async (req, reply) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return reply.code(401).send({ error: 'credenciales inválidas' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(normalize(username));
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return reply.code(401).send({ error: 'credenciales inválidas' });
  }
  if (user.expires_at && user.expires_at < Date.now()) {
    return reply.code(403).send({ error: 'cuenta vencida' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
    .run(token, user.id, Date.now());
  reply.setCookie('session', token, cookieOptions());
  return { username: user.username, role: user.role };
});

app.post('/api/logout', async (req, reply) => {
  if (req.cookies.session) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.cookies.session);
  }
  reply.clearCookie('session', { path: '/', secure: cookieOptions().secure });
  return { ok: true };
});

app.get('/api/me', { preHandler: requireAuth }, async (req) => req.user);

// Admin: crear usuario con vencimiento (days = 0 significa sin vencimiento)
app.post('/api/admin/users', { preHandler: requireAdmin }, async (req, reply) => {
  const { username, password, days = 30, role = 'user' } = req.body || {};
  const error = validateNewUser({ username, password, days, role });
  if (error) return reply.code(400).send({ error });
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

  let size;
  try {
    size = fs.statSync(track.path).size;
  } catch {
    // El archivo ya no está en disco: 404 limpio en vez de una excepción.
    return reply.code(404).send({ error: 'archivo no encontrado' });
  }
  reply.header('Accept-Ranges', 'bytes').type(mimeTypeForFile(track.path));

  const range = req.headers.range;
  if (!range) {
    reply.header('Content-Length', size);
    return reply.send(fs.createReadStream(track.path));
  }

  // Valida el rango: "bytes=123-456", "bytes=123-" o "bytes=-500".
  // Cualquier otra cosa (o un rango fuera del archivo) es 416.
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) {
    return reply.code(416).header('Content-Range', `bytes */${size}`).send();
  }
  let start;
  let end;
  if (match[1] === '' && match[2] !== '') {
    // Sufijo: los últimos N bytes.
    const suffix = Number(match[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = match[1] === '' ? 0 : Number(match[1]);
    end = match[2] === '' ? size - 1 : Number(match[2]);
  }
  if (
    !Number.isInteger(start) || !Number.isInteger(end)
    || start < 0 || end < start || start >= size || end >= size
  ) {
    return reply.code(416).header('Content-Range', `bytes */${size}`).send();
  }

  reply.code(206)
    .header('Content-Range', `bytes ${start}-${end}/${size}`)
    .header('Content-Length', end - start + 1);
  const stream = fs.createReadStream(track.path, { start, end });
  stream.on('error', (err) => {
    app.log.error({ err }, 'Error leyendo el archivo de audio');
    stream.destroy();
  });
  return reply.send(stream);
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
    if (!Number.isInteger(days) || days < 0 || days > 3650) {
      return reply.code(400).send({ error: 'days debe ser un entero entre 0 y 3650 (0 = sin vencimiento)' });
    }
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
scanLibrary()
  .then((n) => app.log.info(`Biblioteca escaneada: ${n} canciones`))
  .catch((err) => app.log.error({ err }, 'No se pudo escanear la biblioteca inicial'));
