// Tests de las salas de karaoke (node:test, sin red).
// Prueban solo server/src/rooms.js, en memoria: no levantan el servidor
// ni tocan la base de datos.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addToQueue,
  advanceQueue,
  closeRoom,
  createRoom,
  getRoom,
  guestJoin,
  joinRoom,
  kickMember,
  resetState,
  validateGuestToken,
} from '../src/rooms.js';

const host = { id: 1, username: 'osvaldo' };
const user2 = { id: 2, username: 'ana' };
const trackA = { id: 10, title: 'Canción A', artist: 'Artista A' };
const trackB = { id: 11, title: 'Canción B', artist: 'Artista B' };
const trackC = { id: 12, title: 'Canción C', artist: 'Artista C' };

beforeEach(() => resetState());

function assertThrowsStatus(fn, status) {
  assert.throws(fn, (err) => {
    assert.equal(err.status, status, `se esperaba status ${status}, llegó ${err.status} (${err.message})`);
    return true;
  });
}

test('crear sala: código de 6 caracteres, abierta y con el anfitrión como miembro', () => {
  const room = createRoom(host, 'Fiesta en casa');
  assert.match(room.code, /^[A-Z0-9]{6}$/);
  assert.equal(room.name, 'Fiesta en casa');
  assert.equal(room.status, 'open');
  assert.equal(room.hostUserId, 1);
  assert.equal(room.hostUsername, 'osvaldo');
  assert.equal(room.members.length, 1);
  assert.deepEqual(room.members[0], { id: 'u1', name: 'osvaldo', isGuest: false, isHost: true });
  assert.deepEqual(room.queue, []);
  assert.equal(room.current, null);
});

test('crear varias salas da códigos distintos', () => {
  const codes = new Set();
  for (let i = 0; i < 20; i++) codes.add(createRoom(host, `Sala ${i}`).code);
  assert.equal(codes.size, 20);
});

test('crear sala sin nombre es 400 y con sala inexistente es 404', () => {
  assertThrowsStatus(() => createRoom(host, '   '), 400);
  assert.equal(getRoom('ZZZZZZ'), null);
  assertThrowsStatus(() => joinRoom('ZZZZZZ', user2), 404);
});

test('unirse: un usuario logueado entra como miembro (no invitado)', () => {
  const { code } = createRoom(host, 'Fiesta');
  const room = joinRoom(code, user2);
  assert.equal(room.members.length, 2);
  const ana = room.members.find((m) => m.id === 'u2');
  assert.deepEqual(ana, { id: 'u2', name: 'ana', isGuest: false, isHost: false });
  // Unirse dos veces no duplica al miembro.
  assert.equal(joinRoom(code, user2).members.length, 2);
  // El código no distingue mayúsculas/minúsculas.
  assert.equal(joinRoom(code.toLowerCase(), user2).members.length, 2);
});

test('invitado: entra con apodo y token, y el apodo inválido es 400', () => {
  const { code } = createRoom(host, 'Fiesta');
  const { guestToken, guestId, room } = guestJoin(code, 'Bruno');
  assert.equal(typeof guestToken, 'string');
  assert.ok(guestToken.length >= 32);
  assert.match(guestId, /^g[0-9a-f]+$/);
  const bruno = room.members.find((m) => m.id === guestId);
  assert.deepEqual(bruno, { id: guestId, name: 'Bruno', isGuest: true, isHost: false });
  assert.deepEqual(validateGuestToken(guestToken), { roomCode: code, guestId, nickname: 'Bruno' });

  assertThrowsStatus(() => guestJoin(code, 'A'), 400); // muy corto
  assertThrowsStatus(() => guestJoin(code, 'un apodo demasiado largo para la fiesta'), 400);
  assertThrowsStatus(() => guestJoin(code, 'Bruno<script>'), 400); // caracteres raros
  assert.equal(validateGuestToken('token-inventado'), null);
});

test('agregar a la cola: queda en orden y guarda quién la pidió', () => {
  const { code } = createRoom(host, 'Fiesta');
  joinRoom(code, user2);
  const { guestId } = guestJoin(code, 'Bruno');
  addToQueue(code, 'u1', trackA);
  addToQueue(code, 'u2', trackB);
  addToQueue(code, guestId, trackC);

  const room = getRoom(code);
  assert.equal(room.queue.length, 3);
  assert.deepEqual(room.queue.map((q) => q.title), ['Canción A', 'Canción B', 'Canción C']);
  assert.equal(room.queue[0].requestedBy, 'osvaldo');
  assert.equal(room.queue[0].requestedByGuest, false);
  assert.equal(room.queue[1].requestedBy, 'ana');
  assert.equal(room.queue[2].requestedBy, 'Bruno');
  assert.equal(room.queue[2].requestedByGuest, true);
  // Quien no es miembro no puede pedir canciones.
  assertThrowsStatus(() => addToQueue(code, 'u99', trackA), 403);
});

test('avanzar la cola: pone el primero como actual, en orden, y al vaciarse queda null', () => {
  const { code } = createRoom(host, 'Fiesta');
  joinRoom(code, user2);
  addToQueue(code, 'u1', trackA);
  addToQueue(code, 'u2', trackB);

  const first = advanceQueue(code, host.id);
  assert.equal(first.trackId, 10);
  assert.equal(first.title, 'Canción A');
  assert.equal(first.requestedBy, 'osvaldo');
  assert.ok(first.startedAt > 0);
  let room = getRoom(code);
  assert.equal(room.current.trackId, 10);
  assert.deepEqual(room.queue.map((q) => q.title), ['Canción B']);

  const second = advanceQueue(code, host.id);
  assert.equal(second.trackId, 11);
  room = getRoom(code);
  assert.deepEqual(room.queue, []);

  // Cola vacía: no hay canción actual.
  assert.equal(advanceQueue(code, host.id), null);
  assert.equal(getRoom(code).current, null);
});

test('sacar invitado: sale de miembros, se invalida su token y sus pedidos salen de la cola', () => {
  const { code } = createRoom(host, 'Fiesta');
  const { guestToken, guestId } = guestJoin(code, 'Bruno');
  addToQueue(code, guestId, trackC);
  addToQueue(code, 'u1', trackA);

  const room = kickMember(code, host.id, guestId);
  assert.equal(room.members.some((m) => m.id === guestId), false);
  assert.equal(validateGuestToken(guestToken), null);
  assert.deepEqual(room.queue.map((q) => q.title), ['Canción A']);
  // Sacar a alguien que no está es 404, y el anfitrión no puede sacarse a sí mismo.
  assertThrowsStatus(() => kickMember(code, host.id, 'g000000000000'), 404);
  assertThrowsStatus(() => kickMember(code, host.id, 'u1'), 400);
});

test('cerrar sala: queda cerrada, se invalidan los tokens y ya no se puede usar', () => {
  const { code } = createRoom(host, 'Fiesta');
  const { guestToken } = guestJoin(code, 'Bruno');
  joinRoom(code, user2);
  addToQueue(code, 'u2', trackB);

  const closed = closeRoom(code, host.id);
  assert.equal(closed.status, 'closed');
  assert.equal(validateGuestToken(guestToken), null);
  assert.equal(getRoom(code).status, 'closed');
  assertThrowsStatus(() => joinRoom(code, { id: 3, username: 'carla' }), 410);
  assertThrowsStatus(() => guestJoin(code, 'Diego'), 410);
  assertThrowsStatus(() => addToQueue(code, 'u2', trackA), 410);
  assertThrowsStatus(() => advanceQueue(code, host.id), 410);
  // Cerrar dos veces no falla.
  assert.equal(closeRoom(code, host.id).status, 'closed');
});

test('un invitado no puede avanzar la cola, sacar gente ni cerrar la sala', () => {
  const { code } = createRoom(host, 'Fiesta');
  const { guestId } = guestJoin(code, 'Bruno');
  addToQueue(code, 'u1', trackA);

  assertThrowsStatus(() => advanceQueue(code, guestId), 403);
  assertThrowsStatus(() => kickMember(code, guestId, 'u1'), 403);
  assertThrowsStatus(() => closeRoom(code, guestId), 403);
  assert.equal(getRoom(code).status, 'open');
  assert.equal(getRoom(code).current, null);
});

test('un usuario que no es anfitrión tampoco puede avanzar la cola ni cerrar', () => {
  const { code } = createRoom(host, 'Fiesta');
  joinRoom(code, user2);
  addToQueue(code, 'u1', trackA);

  assertThrowsStatus(() => advanceQueue(code, user2.id), 403);
  assertThrowsStatus(() => kickMember(code, user2.id, 'u1'), 403);
  assertThrowsStatus(() => closeRoom(code, user2.id), 403);
});
