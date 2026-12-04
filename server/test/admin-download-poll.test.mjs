// Polling de progreso de descargas en el panel admin: un fallo
// transitorio de red no debe detener la encuesta; solo tras 5 fallos
// seguidos (o un 401/403 de sesión expirada) se detiene con error.
// El test carga el <script> real de admin/index.html en una vm con un
// DOM mínimo y un fetch guionado, y maneja el polling a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import path from 'node:path';

const adminHtml = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'admin', 'index.html'),
  'utf8',
);
const scriptSrc = adminHtml.slice(
  adminHtml.indexOf('<script>') + '<script>'.length,
  adminHtml.indexOf('</script>'),
);

function makeElement() {
  return {
    textContent: '',
    value: '',
    disabled: false,
    className: '',
    classList: { add() {}, remove() {} },
    addEventListener() {},
    append() {},
    click() {},
  };
}

// outcomes: por cada GET /api/admin/download/status, uno de:
//  'network-error' | 'unauthorized' | { id, status, done, total, ... }
function loadAdmin(outcomes) {
  const els = new Map();
  const timers = new Map();
  const cleared = new Set();
  let nextTimerId = 1;
  let statusCalls = 0;
  const sandbox = {
    console,
    location: { href: '', protocol: 'http:', hostname: 'localhost' },
    confirm: () => true,
    document: {
      getElementById: (id) => {
        if (!els.has(id)) els.set(id, makeElement());
        return els.get(id);
      },
      createElement: () => makeElement(),
      createTextNode: (t) => ({ textContent: t }),
    },
    setInterval: (cb, ms) => {
      const id = nextTimerId++;
      timers.set(id, { cb, ms });
      return id;
    },
    clearInterval: (id) => {
      cleared.add(id);
      timers.delete(id);
    },
    fetch: async (url) => {
      const p = String(url).replace(/^\/api/, '');
      if (p === '/me') return { ok: true, json: async () => ({ role: 'user' }) };
      if (p === '/admin/download-requests') return { ok: true, json: async () => [] };
      if (p === '/tracks') return { ok: true, json: async () => [] };
      if (p === '/admin/download/status') {
        const outcome = outcomes[statusCalls++];
        if (outcome === 'network-error') throw new TypeError('Failed to fetch');
        if (outcome === 'unauthorized') {
          return { ok: false, status: 401, json: async () => ({ error: 'no autorizado' }) };
        }
        return { ok: true, status: 200, json: async () => outcome };
      }
      return { ok: true, json: async () => ({}) };
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(scriptSrc, sandbox, { filename: 'admin/index.html' });
  // Deja correr el api('/me') del arranque (rol user: no entra a mostrar()).
  return { sandbox, els, cleared, timers };
}

const tick = () => new Promise((r) => setImmediate(r));
const runningJob = {
  id: 'job1', status: 'running', done: 1, total: 3, current: 'Canción', downloaded: [],
};

test('1-2 fallos de red no detienen la encuesta y se recupera al volver el servidor', async () => {
  const { sandbox, els, cleared, timers } = loadAdmin(['network-error', 'network-error', runningJob]);
  await tick();
  sandbox.iniciarEncuestaDescarga();
  const [timerId] = [...timers.keys()];
  await sandbox.consultarEstadoDescarga();
  assert.equal(els.get('dlStatus').textContent, 'Reintentando consultar el progreso…');
  assert.equal(cleared.has(timerId), false);
  await sandbox.consultarEstadoDescarga();
  assert.equal(els.get('dlStatus').textContent, 'Reintentando consultar el progreso…');
  assert.equal(cleared.has(timerId), false);
  await sandbox.consultarEstadoDescarga();
  assert.match(els.get('dlStatus').textContent, /^Descargando… 1 de 3/);
  assert.equal(cleared.has(timerId), false);
});

test('tras 5 fallos seguidos se detiene con el mensaje de error', async () => {
  const { sandbox, els, cleared, timers } = loadAdmin(Array(5).fill('network-error'));
  await tick();
  sandbox.iniciarEncuestaDescarga();
  const [timerId] = [...timers.keys()];
  for (let i = 0; i < 4; i++) {
    await sandbox.consultarEstadoDescarga();
    assert.equal(cleared.has(timerId), false);
    assert.equal(els.get('dlStatus').textContent, 'Reintentando consultar el progreso…');
  }
  await sandbox.consultarEstadoDescarga();
  assert.equal(cleared.has(timerId), true);
  assert.equal(els.get('dlStatus').textContent, 'Error al consultar el progreso: Failed to fetch');
});

test('sesión expirada (401) detiene la encuesta de inmediato', async () => {
  const { sandbox, els, cleared, timers } = loadAdmin(['unauthorized']);
  await tick();
  sandbox.iniciarEncuestaDescarga();
  const [timerId] = [...timers.keys()];
  await sandbox.consultarEstadoDescarga();
  assert.equal(cleared.has(timerId), true);
  assert.equal(
    els.get('dlStatus').textContent,
    'Tu sesión expiró: recargá la página e iniciá sesión de nuevo.',
  );
});

test('el contador de fallos se reinicia al recuperarse', async () => {
  const { sandbox, els, cleared, timers } = loadAdmin([
    'network-error', 'network-error', runningJob,
    'network-error', 'network-error', 'network-error', 'network-error',
    'network-error',
  ]);
  await tick();
  sandbox.iniciarEncuestaDescarga();
  const [timerId] = [...timers.keys()];
  await sandbox.consultarEstadoDescarga();
  await sandbox.consultarEstadoDescarga();
  await sandbox.consultarEstadoDescarga(); // se recupera
  assert.match(els.get('dlStatus').textContent, /^Descargando…/);
  for (let i = 0; i < 4; i++) {
    await sandbox.consultarEstadoDescarga();
    assert.equal(cleared.has(timerId), false);
  }
  await sandbox.consultarEstadoDescarga(); // 5º fallo seguido tras la recuperación
  assert.equal(cleared.has(timerId), true);
});

test('al terminar bien se detiene y se actualizan solicitudes y contador', async () => {
  const { sandbox, els, cleared, timers } = loadAdmin([
    { id: 'job1', status: 'done', downloaded: ['a.opus'], tracks: 26 },
  ]);
  await tick();
  sandbox.iniciarEncuestaDescarga();
  const [timerId] = [...timers.keys()];
  await sandbox.consultarEstadoDescarga();
  assert.equal(cleared.has(timerId), true);
  assert.match(els.get('dlStatus').textContent, /^Descarga completa: 1 canción/);
  assert.equal(els.get('reqStatus').textContent, 'No hay solicitudes pendientes.');
  assert.equal(els.get('statTracks').textContent, 0);
});
