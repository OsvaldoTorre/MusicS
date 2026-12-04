import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import { db } from './db.js';
import { scanLibrary } from './library.js';
import { validateYouTubeUrl, validateSpotifyUrl, downloadFromUrl, detectTool } from './download.js';
import { getDownloadJobStatus, startDownloadJob } from './jobs.js';
import {
  approveAndExecuteDownloadRequest,
  createDownloadRequest,
  listAllDownloadRequests,
  listUserDownloadRequests,
  rejectDownloadRequest,
} from './requests.js';
import { getLyricsJobStatus, startLyricsJob } from './lyrics.js';
import { mimeTypeForFile } from './formats.js';
import { searchStations, topStations } from './radio.js';
import {
  addToQueue,
  advanceQueue,
  closeRoom,
  createRoom,
  getRoom,
  guestJoin,
  joinRoom,
  kickMember,
  normalizeRoomCode,
  validateGuestToken,
} from './rooms.js';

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

// Invitados de una sala de karaoke: token en el header X-Guest-Token
// (en <img> de portada no se pueden poner headers, así que en los GET
// también se acepta ?guestToken= en la URL). El token NUNCA vale como
// sesión: /api/me, admin, descargas y /api/stream siguen exigiendo la
// cookie de sesión (requireAuth/requireAdmin no miran este token).
function guestFromRequest(req) {
  const token = req.headers['x-guest-token'] || req.query?.guestToken;
  if (!token || typeof token !== 'string') return null;
  return validateGuestToken(token);
}

// Solo lectura para invitados: ver lista de canciones, letra y portada.
// Nada más: no les da acceso a /api/me, playlists del servidor,
// descargas, admin ni streaming.
async function requireAuthOrGuest(req, reply) {
  const user = currentUser(req);
  if (user) { req.user = user; return; }
  const guest = guestFromRequest(req);
  if (guest) { req.guest = guest; return; }
  return reply.code(401).send({ error: 'no autorizado' });
}

// Acceso a una sala: usuario logueado (cualquiera, el código es el
// secreto) o invitado con un token válido DE ESA sala. Devuelve
// { user, memberId } o { guest, memberId }, o null sin acceso.
function roomAccess(req, code) {
  const user = currentUser(req);
  if (user) return { user, memberId: `u${user.id}` };
  const guest = guestFromRequest(req);
  if (guest && guest.roomCode === normalizeRoomCode(code)) {
    return { guest, memberId: guest.guestId };
  }
  return null;
}

function roomError(reply, err) {
  return reply.code(err.status || 400).send({ error: err.message || 'error en la sala' });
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

// Formato del archivo en mayúsculas (MP3, FLAC, OPUS, ...),
// derivado de la extensión del path. No se guarda en la base.
function formatForFile(filePath) {
  return path.extname(String(filePath || '')).replace(/^\./, '').toUpperCase();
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

// ---------- Radio en vivo real (Radio Browser, ver server/src/radio.js) ----------
// El servidor hace de proxy con caché de 10 minutos: el frontend nunca
// llama directo a Radio Browser. El audio se reproduce directo desde la
// URL del stream, sin transcodificar y sin pasar por el servidor.
app.get('/api/radio/top', { preHandler: requireAuth }, async (req, reply) => {
  try {
    return { stations: await topStations(req.query?.limit) };
  } catch (err) {
    return reply.code(err.statusCode || 502).send({ error: err.message || 'no se pudo cargar la radio' });
  }
});

// Búsqueda de estaciones: ?name=&country=&tag=&limit= (al menos un filtro).
// 400 si no viene ningún filtro; 502 si Radio Browser no responde.
app.get('/api/radio/stations', { preHandler: requireAuth }, async (req, reply) => {
  const { name, country, tag, limit } = req.query || {};
  try {
    return { stations: await searchStations({ name, country, tag, limit }) };
  } catch (err) {
    return reply.code(err.statusCode || 502).send({ error: err.message || 'no se pudo buscar estaciones' });
  }
});

// ---------- Salas de karaoke para fiestas (ver server/src/rooms.js) ----------
// Estado solo en memoria: se pierde si el servidor reinicia. Sin
// WebSocket: el frontend sondea GET /api/rooms/:code cada 3 segundos.

app.post('/api/rooms', { preHandler: requireAuth }, async (req, reply) => {
  try {
    const { name } = req.body || {};
    return reply.code(201).send(createRoom(req.user, name));
  } catch (err) {
    return roomError(reply, err);
  }
});

app.post('/api/rooms/join', { preHandler: requireAuth }, async (req, reply) => {
  try {
    const { code } = req.body || {};
    return joinRoom(code, req.user);
  } catch (err) {
    return roomError(reply, err);
  }
});

// Sin auth: entrar como invitado con código + apodo. Devuelve el token
// de invitado, que el frontend guarda en localStorage y manda en el
// header X-Guest-Token. Expira al cerrar la sala.
app.post('/api/rooms/guest-join', async (req, reply) => {
  try {
    const { code, nickname } = req.body || {};
    return guestJoin(code, nickname);
  } catch (err) {
    return roomError(reply, err);
  }
});

app.get('/api/rooms/:code', async (req, reply) => {
  const access = roomAccess(req, req.params.code);
  if (!access) return reply.code(401).send({ error: 'no autorizado' });
  const room = getRoom(req.params.code);
  if (!room) return reply.code(404).send({ error: 'la sala no existe' });
  return room;
});

app.post('/api/rooms/:code/queue', async (req, reply) => {
  const access = roomAccess(req, req.params.code);
  if (!access) return reply.code(401).send({ error: 'no autorizado' });
  const { trackId } = req.body || {};
  const track = db.prepare('SELECT id, title, artist FROM tracks WHERE id = ?').get(trackId);
  if (!track) return reply.code(404).send({ error: 'no existe' });
  try {
    const item = addToQueue(req.params.code, access.memberId, track);
    return { ok: true, item, room: getRoom(req.params.code) };
  } catch (err) {
    return roomError(reply, err);
  }
});

// Solo el anfitrión avanza la cola, saca gente y cierra la sala.
app.post('/api/rooms/:code/next', { preHandler: requireAuth }, async (req, reply) => {
  try {
    const current = advanceQueue(req.params.code, req.user.id);
    return { ok: true, current, room: getRoom(req.params.code) };
  } catch (err) {
    return roomError(reply, err);
  }
});

app.post('/api/rooms/:code/kick', { preHandler: requireAuth }, async (req, reply) => {
  try {
    const { memberId } = req.body || {};
    if (typeof memberId !== 'string' || !memberId) {
      return reply.code(400).send({ error: 'falta memberId' });
    }
    return kickMember(req.params.code, req.user.id, memberId);
  } catch (err) {
    return roomError(reply, err);
  }
});

app.post('/api/rooms/:code/close', { preHandler: requireAuth }, async (req, reply) => {
  try {
    return closeRoom(req.params.code, req.user.id);
  } catch (err) {
    return roomError(reply, err);
  }
});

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

// Admin: buscar en segundo plano las letras sincronizadas (LRC)
// faltantes en lrclib (https://lrclib.net, sin clave). Arranca el
// trabajo sin esperar a que termine y devuelve el estado actual.
// 409 si ya hay una búsqueda en curso.
app.post('/api/admin/lyrics/fetch', { preHandler: requireAdmin }, async (req, reply) => {
  const { started, status } = startLyricsJob();
  if (!started) {
    return reply.code(409).send({
      error: 'ya hay una búsqueda de letras en curso',
      ...status,
    });
  }
  return status;
});

// Admin: estado/progreso de la búsqueda de letras (ver server/src/lyrics.js).
app.get('/api/admin/lyrics/status', { preHandler: requireAdmin }, async () => getLyricsJobStatus());

// Admin: descargar música desde YouTube (yt-dlp) o Spotify (spotdl),
// canción, álbum o playlist, como Opus 192 kbps a MUSIC_DIR/Artista/Álbum.
// La descarga corre como trabajo en segundo plano (ver server/src/jobs.js):
// el POST responde 202 de inmediato con el trabajo arrancado, sin
// esperar a que termine (antes era síncrono y el nginx cortaba a los
// 60 s con 504 mientras la descarga seguía). El progreso se consulta en
// GET /api/admin/download/status. Body: { url, tool? } con tool 'yt-dlp'
// o 'spotdl'; si no viene, se autodetecta por el host de la URL.
// 400: URL/herramienta inválida o no coincidente · 409: ya hay una
// descarga en curso (el error trae el trabajo en curso en `job`) · 503:
// herramienta no disponible en el servidor.
app.post('/api/admin/download', { preHandler: requireAdmin }, async (req, reply) => {
  const { url, tool } = req.body || {};
  if (typeof url !== 'string' || (!validateYouTubeUrl(url) && !validateSpotifyUrl(url))) {
    return reply.code(400).send({ error: 'URL inválida: pegá un link de YouTube o de Spotify' });
  }
  if (tool !== undefined && tool !== 'yt-dlp' && tool !== 'spotdl') {
    return reply.code(400).send({ error: "tool debe ser 'yt-dlp' o 'spotdl'" });
  }
  try {
    const { job } = startDownloadJob({
      kind: 'url',
      label: url,
      tool: tool || detectTool(url),
      execute: ({ onProgress }) => downloadFromUrl(url, tool, { onProgress }),
    });
    return reply.code(202).send({ job });
  } catch (err) {
    if (err.statusCode === 409) {
      return reply.code(409).send({ error: err.message, job: err.job || getDownloadJobStatus() });
    }
    return reply.code(err.statusCode || 500).send({ error: err.message || 'no se pudo descargar' });
  }
});

// Admin: estado del trabajo de descarga en curso (o del último
// terminado): { status: 'idle'|'running'|'done'|'failed', total, done,
// current, downloaded, tracks, error }. El panel admin lo consulta
// cada 2 segundos mientras corre.
app.get('/api/admin/download/status', { preHandler: requireAdmin }, async () => getDownloadJobStatus());

// Estado del trabajo de descarga para cualquier usuario logueado (sin
// admin): la app lo consulta cada 5 segundos y, cuando un trabajo pasa
// a 'done', vuelve a pedir /api/tracks para que la canción nueva
// aparezca en la biblioteca sin recargar la página. Sin el trabajo, la
// descarga seguiría siendo invisible hasta recargar.
app.get('/api/downloads/status', { preHandler: requireAuth }, async () => getDownloadJobStatus());

// ---------- Solicitudes de descarga (ver server/src/requests.js) ----------
// Un usuario busca una canción, no está en la biblioteca y pide que se
// descargue. Solo el admin decide: mientras la solicitud está pendiente
// no se descarga nada. Al aprobarla, la descarga arranca en segundo
// plano (Opus 192, con escaneo al terminar) y la respuesta no espera.

// Pedir una descarga: { query, tool? } con query de hasta 200
// caracteres y tool 'yt-dlp' o 'spotdl' (si no viene, 'yt-dlp').
// 400: búsqueda vacía, demasiado larga o herramienta inválida.
// Si quien pide es admin, la solicitud nace aprobada y la descarga
// arranca en segundo plano; si no, queda 'pending' y no se descarga nada.
app.post('/api/download-requests', { preHandler: requireAuth }, async (req, reply) => {
  const { query, tool } = req.body || {};
  try {
    const created = createDownloadRequest({
      userId: req.user.id,
      username: req.user.username,
      query,
      tool,
    });
    if (req.user.role !== 'admin') return reply.code(201).send(created);
    const { request, done } = approveAndExecuteDownloadRequest(created.id);
    done.catch((err) => app.log.error({ err }, 'Error en la descarga de una solicitud aprobada'));
    return reply.code(201).send(request);
  } catch (err) {
    return reply.code(err.statusCode || 500).send({ error: err.message || 'no se pudo crear la solicitud' });
  }
});

// Mis solicitudes, más recientes primero (cada usuario ve solo las suyas).
app.get('/api/download-requests', { preHandler: requireAuth }, async (req) =>
  listUserDownloadRequests(req.user.id));

// Admin: todas las solicitudes, pendientes primero.
app.get('/api/admin/download-requests', { preHandler: requireAdmin }, async () =>
  listAllDownloadRequests());

// Admin: aprobar una solicitud pendiente y arrancar su descarga en
// segundo plano. 404 si no existe, 409 si ya fue decidida o si ya hay
// una descarga en curso (en ese caso la solicitud sigue 'pending' y se
// puede aprobar de nuevo cuando la otra termine).
app.post('/api/admin/download-requests/:id/approve', { preHandler: requireAdmin }, async (req, reply) => {
  try {
    const { request, done } = approveAndExecuteDownloadRequest(Number(req.params.id));
    done.catch((err) => app.log.error({ err }, 'Error en la descarga de una solicitud aprobada'));
    return request;
  } catch (err) {
    return reply.code(err.statusCode || 500).send({ error: err.message || 'no se pudo aprobar la solicitud' });
  }
});

// Admin: rechazar una solicitud pendiente. No se descarga nada.
// 404 si no existe, 409 si ya fue decidida.
app.post('/api/admin/download-requests/:id/reject', { preHandler: requireAdmin }, async (req, reply) => {
  try {
    return rejectDownloadRequest(Number(req.params.id));
  } catch (err) {
    return reply.code(err.statusCode || 500).send({ error: err.message || 'no se pudo rechazar la solicitud' });
  }
});

app.get('/api/tracks', { preHandler: requireAuthOrGuest }, async () =>
  db.prepare('SELECT id, title, artist, album, genre, duration, path FROM tracks ORDER BY artist, album, title').all()
    // El path es interno (sirve para derivar el formato) y no se expone.
    .map(({ path: filePath, ...track }) => ({ ...track, format: formatForFile(filePath) }))
);

app.get('/api/tracks/:id', { preHandler: requireAuthOrGuest }, async (req, reply) => {
  const row = db.prepare('SELECT id, title, artist, album, genre, duration, lyrics, path FROM tracks WHERE id = ?')
    .get(req.params.id);
  if (!row) return reply.code(404).send({ error: 'no existe' });
  const { path: filePath, ...track } = row;
  return { ...track, format: formatForFile(filePath) };
});

// Portada embebida en el archivo de audio (no se guarda en la base:
// se lee del archivo en cada pedido).
app.get('/api/cover/:id', { preHandler: requireAuthOrGuest }, async (req, reply) => {
  const track = db.prepare('SELECT path FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return reply.code(404).send({ error: 'no existe' });
  let picture;
  try {
    const meta = await parseFile(track.path);
    picture = meta.common.picture?.[0];
  } catch {
    // El archivo ya no está en disco o no se pudo leer: sin portada.
    return reply.code(404).send({ error: 'sin portada' });
  }
  if (!picture) return reply.code(404).send({ error: 'sin portada' });
  return reply.type(picture.format || 'image/jpeg').send(Buffer.from(picture.data));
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
