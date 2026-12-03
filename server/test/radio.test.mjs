// Tests del proxy de radio (Radio Browser): normalización, búsqueda,
// top, caché en memoria y errores, todo con un fetch falso (sin red real).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearRadioCache,
  clampLimit,
  normalizeStation,
  searchStations,
  topStations,
} from '../src/radio.js';

const RAW = {
  stationuuid: 'uuid-1',
  name: '  Radio Test FM ',
  url_resolved: 'https://stream.example.com/live.mp3',
  url: 'http://stream.example.com/live.mp3',
  favicon: 'https://example.com/logo.png',
  country: 'Mexico',
  countrycode: 'MX',
  tags: 'rock, pop, , cumbia, jazz',
  bitrate: 128,
  codec: 'MP3',
  votes: 42,
  clickcount: 100,
  language: 'spanish',
};

test('normalizeStation deja la estación lista para el frontend', () => {
  const st = normalizeStation(RAW);
  assert.equal(st.id, 'uuid-1');
  assert.equal(st.name, 'Radio Test FM');
  assert.equal(st.url, 'https://stream.example.com/live.mp3');
  assert.equal(st.favicon, 'https://example.com/logo.png');
  assert.equal(st.country, 'Mexico');
  assert.equal(st.countrycode, 'MX');
  assert.deepEqual(st.tags, ['rock', 'pop', 'cumbia']);
  assert.equal(st.bitrate, 128);
  assert.equal(st.codec, 'MP3');
  assert.equal(st.votes, 42);
});

test('normalizeStation descarta estaciones sin URL y tolera campos vacíos', () => {
  assert.equal(normalizeStation({ name: 'Sin stream' }), null);
  assert.equal(normalizeStation({ url_resolved: '  ' }), null);
  assert.equal(normalizeStation(null), null);
  assert.equal(normalizeStation('texto'), null);
  const st = normalizeStation({ stationuuid: 'x', url: 'https://a.b/c' });
  assert.equal(st.name, 'Sin nombre');
  assert.deepEqual(st.tags, []);
  assert.equal(st.bitrate, 0);
});

test('clampLimit limita entre 1 y 50 con 24 por defecto', () => {
  assert.equal(clampLimit(undefined), 24);
  assert.equal(clampLimit('no-numero'), 24);
  assert.equal(clampLimit(0), 1);
  assert.equal(clampLimit(-5), 1);
  assert.equal(clampLimit(12), 12);
  assert.equal(clampLimit(500), 50);
  assert.equal(clampLimit('10'), 10);
});

function fakeFetch(routes) {
  const counter = { n: 0 };
  const callsByUrl = [];
  const fetchFn = async (url) => {
    counter.n += 1;
    callsByUrl.push(url);
    for (const [match, body, ok = true] of routes) {
      if (url.includes(match)) {
        return { ok, json: async () => body };
      }
    }
    return { ok: false, json: async () => ({}) };
  };
  return { fetchFn, counter, callsByUrl };
}

test('topStations pide las más votadas y cachea 10 minutos', async () => {
  clearRadioCache();
  const { fetchFn, counter } = fakeFetch([['topvote/12', [RAW, { name: 'Sin stream' }]]]);
  let now = 1000;
  const first = await topStations(12, { fetchFn, now: () => now });
  assert.equal(first.length, 1); // la sin URL se descarta
  assert.equal(first[0].name, 'Radio Test FM');
  assert.equal(counter.n, 1);
  // Segunda llamada dentro del TTL: no pega a la red.
  const second = await topStations(12, { fetchFn, now: () => now });
  assert.equal(second.length, 1);
  assert.equal(counter.n, 1);
  // Pasados los 10 minutos: vuelve a pedir.
  now += 10 * 60 * 1000 + 1;
  await topStations(12, { fetchFn, now: () => now });
  assert.equal(counter.n, 2);
  clearRadioCache();
});

test('searchStations arma la URL con filtros y exige al menos uno', async () => {
  clearRadioCache();
  await assert.rejects(
    searchStations({}, { fetchFn: async () => { throw new Error('no debería llamarse'); } }),
    (err) => err.statusCode === 400 && /al menos un filtro/.test(err.message),
  );
  await assert.rejects(
    searchStations({ name: '   ', country: '', tag: '' }, { fetchFn: async () => { throw new Error('no debería llamarse'); } }),
    (err) => err.statusCode === 400,
  );

  const { fetchFn, callsByUrl } = fakeFetch([['stations/search', [RAW]]]);
  const found = await searchStations({ country: 'Mexico', tag: 'rock', limit: 5 }, { fetchFn });
  assert.equal(found.length, 1);
  const url = callsByUrl[0];
  assert.match(url, /country=Mexico/);
  assert.match(url, /tag=rock/);
  assert.match(url, /hidebroken=true/);
  assert.match(url, /limit=5/);
  clearRadioCache();
});

test('searchStations devuelve 502 claro si Radio Browser no responde', async () => {
  clearRadioCache();
  const failing = async () => { throw new Error('red caída'); };
  await assert.rejects(
    searchStations({ name: 'rock' }, { fetchFn: failing }),
    (err) => err.statusCode === 502 && /no se pudo contactar/.test(err.message),
  );
  const badStatus = async () => ({ ok: false, json: async () => ({}) });
  await assert.rejects(
    topStations(10, { fetchFn: badStatus }),
    (err) => err.statusCode === 502 && /respondió con un error/.test(err.message),
  );
  const badJson = async () => ({ ok: true, json: async () => { throw new Error('no json'); } });
  await assert.rejects(
    topStations(10, { fetchFn: badJson }),
    (err) => err.statusCode === 502 && /inválida/.test(err.message),
  );
  clearRadioCache();
});

test('la caché distingue top de búsqueda y límites distintos', async () => {
  clearRadioCache();
  const { fetchFn, counter } = fakeFetch([
    ['topvote/10', [RAW]],
    ['topvote/20', [{ ...RAW, stationuuid: 'uuid-2', name: 'Otra' }]],
  ]);
  await topStations(10, { fetchFn });
  await topStations(20, { fetchFn });
  assert.equal(counter.n, 2);
  await topStations(10, { fetchFn });
  assert.equal(counter.n, 2); // la de 10 ya estaba cacheada
  clearRadioCache();
});
