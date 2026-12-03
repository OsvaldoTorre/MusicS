// Salas de karaoke para fiestas (server/src/rooms.js).
//
// Estado SOLO EN MEMORIA: las salas, las colas y los tokens de invitado
// se pierden si el servidor reinicia. No hay persistencia en base de
// datos: es a propósito, una fiesta dura una noche.
//
// Una sala:
//   { code, name, hostUserId, hostUsername, createdAt,
//     status: 'open' | 'closed',
//     members: [{ id, name, isGuest, isHost }],
//     queue: [{ id, trackId, title, artist, requestedBy,
//               requestedByGuest, addedAt }],
//     current: { trackId, title, artist, requestedBy, startedAt } | null }
//
// Ids de miembro: los usuarios logueados son `u<id de usuario>` y los
// invitados `g<aleatorio>`. El anfitrión es el único que puede avanzar
// la cola, sacar gente y cerrar la sala.
//
// Tokens de invitado: mapa en memoria token -> { roomCode, guestId,
// nickname }. Al cerrar la sala se invalidan todos sus tokens.
import crypto from 'node:crypto';

export const rooms = new Map();
export const guestTokens = new Map();

// Solo para tests: vacía toda la memoria de salas e invitados.
export function resetState() {
  rooms.clear();
  guestTokens.clear();
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0/I/1 para no confundir

export function normalizeRoomCode(code) {
  return String(code || '').trim().toUpperCase();
}

function generateCode() {
  let code;
  do {
    code = Array.from(crypto.randomBytes(6), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  } while (rooms.has(code));
  return code;
}

function generateId(prefix) {
  return prefix + crypto.randomBytes(6).toString('hex');
}

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

// Copia pública de una sala (sin referencias internas mutables).
export function publicRoom(room) {
  if (!room) return null;
  return {
    code: room.code,
    name: room.name,
    hostUserId: room.hostUserId,
    hostUsername: room.hostUsername,
    createdAt: room.createdAt,
    status: room.status,
    members: room.members.map((m) => ({ ...m })),
    queue: room.queue.map((q) => {
      const { _memberId, ...item } = q; // interno: quién la pidió (no se expone)
      return { ...item };
    }),
    current: room.current ? { ...room.current } : null,
  };
}

function requireRoom(code) {
  const room = rooms.get(normalizeRoomCode(code));
  if (!room) fail(404, 'la sala no existe');
  return room;
}

function requireOpen(room) {
  if (room.status !== 'open') fail(410, 'la sala está cerrada');
}

export function isHost(room, hostId) {
  if (hostId === undefined || hostId === null) return false;
  return room.hostUserId === hostId
    || room.hostMemberId === hostId
    || `u${room.hostUserId}` === String(hostId);
}

function requireHost(room, hostId) {
  if (!isHost(room, hostId)) fail(403, 'solo el anfitrión puede hacer eso');
}

function validateRoomName(name) {
  const clean = String(name || '').trim();
  if (clean.length < 1 || clean.length > 60) {
    fail(400, 'el nombre de la sala debe tener entre 1 y 60 caracteres');
  }
  return clean;
}

export function createRoom(hostUser, name) {
  if (!hostUser || hostUser.id === undefined || hostUser.id === null) {
    fail(401, 'no autorizado');
  }
  const cleanName = validateRoomName(name);
  const code = generateCode();
  const hostMemberId = `u${hostUser.id}`;
  const room = {
    code,
    name: cleanName,
    hostUserId: hostUser.id,
    hostUsername: hostUser.username,
    hostMemberId,
    createdAt: Date.now(),
    status: 'open',
    members: [{ id: hostMemberId, name: hostUser.username, isGuest: false, isHost: true }],
    queue: [],
    current: null,
  };
  rooms.set(code, room);
  return publicRoom(room);
}

export function getRoom(code) {
  const room = rooms.get(normalizeRoomCode(code));
  return room ? publicRoom(room) : null;
}

export function joinRoom(code, user) {
  const room = requireRoom(code);
  requireOpen(room);
  if (!user || user.id === undefined || user.id === null) fail(401, 'no autorizado');
  const memberId = `u${user.id}`;
  if (!room.members.some((m) => m.id === memberId)) {
    room.members.push({ id: memberId, name: user.username, isGuest: false, isHost: false });
  }
  return publicRoom(room);
}

const NICKNAME_RE = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 _-]+$/;

export function validateNickname(nickname) {
  const clean = String(nickname || '').trim();
  if (clean.length < 2 || clean.length > 20 || !NICKNAME_RE.test(clean)) {
    fail(400, 'el apodo debe tener entre 2 y 20 caracteres, solo letras, números, espacios, guion y guion bajo');
  }
  return clean;
}

export function guestJoin(code, nickname) {
  const room = requireRoom(code);
  requireOpen(room);
  const clean = validateNickname(nickname);
  const guestId = generateId('g');
  const guestToken = crypto.randomBytes(16).toString('hex');
  room.members.push({ id: guestId, name: clean, isGuest: true, isHost: false });
  guestTokens.set(guestToken, { roomCode: room.code, guestId, nickname: clean });
  return { guestToken, guestId, room: publicRoom(room) };
}

// Devuelve { roomCode, guestId, nickname } o null si el token no vale.
// Un token deja de valer cuando su sala se cierra (ver closeRoom).
export function validateGuestToken(token) {
  if (!token || typeof token !== 'string') return null;
  const entry = guestTokens.get(token);
  if (!entry) return null;
  const room = rooms.get(entry.roomCode);
  if (!room || room.status !== 'open') return null;
  return { ...entry };
}

export function addToQueue(code, memberId, track) {
  const room = requireRoom(code);
  requireOpen(room);
  const member = room.members.find((m) => m.id === memberId);
  if (!member) fail(403, 'tenés que unirte a la sala primero');
  if (!track || track.id === undefined || track.id === null || !track.title) {
    fail(400, 'canción inválida');
  }
  const item = {
    id: generateId('q'),
    trackId: track.id,
    title: track.title,
    artist: track.artist || '',
    requestedBy: member.name,
    requestedByGuest: member.isGuest,
    addedAt: Date.now(),
    _memberId: member.id, // interno: para sacar sus pedidos si lo expulsan
  };
  room.queue.push(item);
  const { _memberId, ...publicItem } = item;
  return publicItem;
}

// Saca el primero de la cola y lo pone como canción actual.
// Si la cola está vacía, current queda en null. Solo el anfitrión.
export function advanceQueue(code, hostId) {
  const room = requireRoom(code);
  requireHost(room, hostId);
  requireOpen(room);
  const next = room.queue.shift();
  if (!next) {
    room.current = null;
    return null;
  }
  room.current = {
    trackId: next.trackId,
    title: next.title,
    artist: next.artist,
    requestedBy: next.requestedBy,
    startedAt: Date.now(),
  };
  return { ...room.current };
}

export function kickMember(code, hostId, memberId) {
  const room = requireRoom(code);
  requireHost(room, hostId);
  requireOpen(room);
  if (memberId === room.hostMemberId) fail(400, 'no podés sacarte a vos mismo de la sala');
  const idx = room.members.findIndex((m) => m.id === memberId);
  if (idx === -1) fail(404, 'ese miembro no está en la sala');
  const [removed] = room.members.splice(idx, 1);
  // Las canciones que pidió el expulsado también salen de la cola.
  room.queue = room.queue.filter((q) => q._memberId !== memberId);
  // Si el expulsado era invitado, su token deja de valer.
  if (removed.isGuest) {
    for (const [token, entry] of guestTokens) {
      if (entry.guestId === memberId && entry.roomCode === room.code) {
        guestTokens.delete(token);
      }
    }
  }
  return publicRoom(room);
}

export function closeRoom(code, hostId) {
  const room = requireRoom(code);
  requireHost(room, hostId);
  if (room.status === 'closed') return publicRoom(room);
  room.status = 'closed';
  // Al cerrar, se invalidan los tokens de todos los invitados de la sala.
  for (const [token, entry] of guestTokens) {
    if (entry.roomCode === room.code) guestTokens.delete(token);
  }
  return publicRoom(room);
}
