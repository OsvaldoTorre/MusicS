// Radio en vivo con estaciones reales (Radio Browser, https://www.radio-browser.info).
//
// API gratuita sin clave. El servidor hace de proxy para que el frontend
// nunca llame directo a Radio Browser, y cachea cada respuesta 10 minutos
// en memoria (las listas de estaciones cambian poco y así no se golpea
// la API en cada apertura de la vista).
//
// El audio se reproduce directo desde la URL del stream (url_resolved),
// sin transcodificar y sin pasar por el servidor: es un stream en vivo,
// así que no hay seek ni descarga offline.
//
// Si Radio Browser no responde, se devuelve 502 con un mensaje claro;
// el frontend muestra el error y deja probar otra estación.

export const RADIO_CACHE_TTL_MS = 10 * 60 * 1000;
export const RADIO_FETCH_TIMEOUT_MS = 10 * 1000;
const DEFAULT_BASE = 'https://de1.api.radio-browser.info';
const MAX_LIMIT = 50;

function fail(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function baseUrl(deps = {}) {
  return (deps.base || process.env.RADIO_BROWSER_BASE || DEFAULT_BASE).replace(/\/$/, '');
}

// Caché en memoria: clave -> { at, stations }. Solo en memoria: se
// pierde al reiniciar el servidor y se vuelve a llenar sola.
const cache = new Map();
export function clearRadioCache() {
  cache.clear();
}

function cached(key, now) {
  const hit = cache.get(key);
  if (hit && now - hit.at < RADIO_CACHE_TTL_MS) return hit.stations;
  return null;
}

// Normaliza una estación cruda de Radio Browser a lo que usa el frontend.
// Devuelve null si no sirve (sin URL de stream): se descarta.
export function normalizeStation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const url = String(raw.url_resolved || raw.url || '').trim();
  if (!url) return null;
  const name = String(raw.name || '').trim() || 'Sin nombre';
  const tags = String(raw.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3);
  return {
    id: String(raw.stationuuid || raw.uuid || url),
    name,
    url,
    favicon: String(raw.favicon || '').trim(),
    country: String(raw.country || '').trim(),
    countrycode: String(raw.countrycode || '').trim(),
    tags,
    bitrate: Number(raw.bitrate) || 0,
    codec: String(raw.codec || '').trim(),
    votes: Number(raw.votes) || 0,
    clickcount: Number(raw.clickcount) || 0,
    language: String(raw.language || '').trim(),
  };
}

async function fetchJson(url, fetchFn) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RADIO_FETCH_TIMEOUT_MS);
  let res;
  try {
    res = await fetchFn(url, { signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw fail(502, 'Radio Browser tardó demasiado en responder');
    }
    throw fail(502, 'no se pudo contactar el servicio de radio (Radio Browser)');
  } finally {
    clearTimeout(timer);
  }
  if (!res || !res.ok) {
    throw fail(502, 'Radio Browser respondió con un error');
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw fail(502, 'Radio Browser devolvió una respuesta inválida');
  }
  if (!Array.isArray(data)) {
    throw fail(502, 'Radio Browser devolvió una respuesta inválida');
  }
  return data.map(normalizeStation).filter(Boolean);
}

export function clampLimit(value, fallback = 24) {
  const n = Number(value);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(MAX_LIMIT, Math.max(1, n));
}

function cleanFilter(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, 100);
}

// Las estaciones más votadas de Radio Browser.
export async function topStations(limit = 24, deps = {}) {
  const n = clampLimit(limit);
  const key = `top:${n}`;
  const now = (deps.now || Date.now)();
  const hit = cached(key, now);
  if (hit) return hit;
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const stations = await fetchJson(`${baseUrl(deps)}/json/stations/topvote/${n}`, fetchFn);
  cache.set(key, { at: now, stations });
  return stations;
}

// Búsqueda de estaciones por nombre, país y/o género (tag). Al menos un
// filtro tiene que venir con algo: sin filtro, usá topStations.
export async function searchStations({ name, country, tag, limit = 24 } = {}, deps = {}) {
  const q = {
    name: cleanFilter(name),
    country: cleanFilter(country),
    tag: cleanFilter(tag),
  };
  if (!q.name && !q.country && !q.tag) {
    throw fail(400, 'indicá al menos un filtro para buscar estaciones: name, country o tag');
  }
  const n = clampLimit(limit);
  const key = `search:${q.name}|${q.country}|${q.tag}|${n}`;
  const now = (deps.now || Date.now)();
  const hit = cached(key, now);
  if (hit) return hit;
  const params = new URLSearchParams({ order: 'votes', reverse: 'true', hidebroken: 'true', limit: String(n) });
  if (q.name) params.set('name', q.name);
  if (q.country) params.set('country', q.country);
  if (q.tag) params.set('tag', q.tag);
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const stations = await fetchJson(`${baseUrl(deps)}/json/stations/search?${params}`, fetchFn);
  cache.set(key, { at: now, stations });
  return stations;
}
