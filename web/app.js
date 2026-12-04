/* MusicS — frontend web (vanilla JS, sin frameworks).
   Contrato de API: /api/login, /api/me, /api/logout, /api/tracks,
   /api/tracks/:id (lyrics), /api/cover/:id, /api/stream/:id,
   /api/rooms* (salas de karaoke, sondeo cada 3 s, sin WebSocket).
   Sin transcodificar: se muestra el formato real del archivo.
   Playlists, favoritos e historial son locales (localStorage).
   Invitados: entran con código + apodo (token en localStorage, header
   X-Guest-Token); solo ven biblioteca/letra y piden canciones. */
'use strict';

const $ = (id) => document.getElementById(id);
const audio = $('audio');

/* ---------- Iconos SVG inline (nunca emojis como iconos de UI) ---------- */
const ICONS = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6zM20 6v12L9 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2zM4 6v12l11-6z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zM9.5 14A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v2H3zm0 6h18v2H3zm0 6h18v2H3z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>',
  radio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8zm0-11a3 3 0 1 0 3 3 3 3 0 0 0-3-3z"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-3.3 0-8 1.7-8 5v2h16v-2c0-3.3-4.7-5-8-5z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 15.6 12 3.6 3.6 0 0 1 12 15.6z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.47 4.47 0 0 0 16.5 12zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8zm1-12h-2v6l4.2 3.5 1-1.6-3.2-2.4z"/></svg>',
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>',
  compass: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm4.9 8.6l-2.1 5.2-5.2 2.1 2.1-5.2z"/></svg>',
  users: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zM8 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.7 0-8 1.3-8 4v3h9v-3c0-.6.1-1.1.3-1.6A11.6 11.6 0 0 0 8 13zm8 0c-.3 0-.6 0-1 .1 1.2.8 2 2 2 3.4V20h7v-3c0-2.7-5.3-4-8-4z"/></svg>',
  chart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z"/></svg>',
  music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
};
const icon = (name) => ICONS[name] || '';
function fillIcons(root) {
  (root || document).querySelectorAll('.ic[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
}

/* ---------- Utilidades ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => {
  if (s == null || isNaN(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return m + ':' + sec;
};
const fmtDateTime = (iso) => {
  try { return new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
};
const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return ''; }
};
function hashStr(s) {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seededShuffle(arr, seed) {
  const out = arr.slice();
  const rnd = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}
const todayKey = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

const GRADIENTS = [
  ['#A238FF', '#EF5466'], ['#FF7A59', '#EF5466'], ['#A238FF', '#5B2EE5'],
  ['#EF5466', '#FF7A59'], ['#2E9BFF', '#A238FF'], ['#00C6A2', '#2E9BFF'],
  ['#FFB03A', '#EF5466'], ['#7C5CFF', '#00C6A2'],
];
function gradientFor(key) {
  const g = GRADIENTS[hashStr(key) % GRADIENTS.length];
  return 'linear-gradient(135deg,' + g[0] + ',' + g[1] + ')';
}
/* Portada: img real de /api/cover/:id; si da 404, onerror quita la img y
   queda el degradado determinista con la inicial (sin fotos externas). */
function coverHTML(track, cls) {
  const key = (track.album || '') + '|' + (track.artist || '') + '|' + (track.title || '');
  const initial = esc(String(track.title || '?').trim().charAt(0).toUpperCase() || '?');
  // Las <img> no pueden mandar headers: el token de invitado va en la URL.
  const guestQs = guest && guest.guestToken ? '?guestToken=' + encodeURIComponent(guest.guestToken) : '';
  // La radio en vivo no es un track: no tiene portada que pedir.
  const img = track.live ? '' : '<img src="/api/cover/' + esc(String(track.id)) + guestQs + '" alt="" loading="lazy" onerror="this.remove()">';
  return '<span class="cover ' + esc(cls || '') + '" style="background:' + gradientFor(key) + '">' +
    '<span aria-hidden="true">' + initial + '</span>' + img + '</span>';
}
function formatBadge(t) {
  return t && t.format ? '<span class="badge">' + esc(String(t.format).toUpperCase()) + '</span>' : '';
}

/* ---------- Clasificación de lanzamientos (funciones puras) ----------
   Regla: 1-2 canciones = Sencillo; 3-6 canciones = EP; 7 o más canciones
   con 30 minutos o más = Álbum. Un lanzamiento de 7 o más canciones pero
   de menos de 30 minutos es EP (la regla de duración manda en ese caso:
   un EP es, por definición, un lanzamiento corto). Los bordes:
   2 canciones -> Sencillo, 3 -> EP, 6 -> EP, 7 con 35 min -> Álbum,
   7 con 25 min -> EP, 5 con 29 o 31 min -> EP (manda el conteo 3-6). */
function classifyRelease(trackCount, totalSeconds) {
  const n = Math.max(0, Math.floor(Number(trackCount) || 0));
  const secs = Math.max(0, Number(totalSeconds) || 0);
  if (n <= 2) return 'Sencillo';
  if (n >= 7 && secs >= 1800) return 'Álbum';
  return 'EP';
}
const RELEASE_TYPE_LABELS = { 'Álbum': 'Álbumes', 'EP': 'EP', 'Sencillo': 'Sencillos' };
/* Agrupa las canciones de un artista por álbum (metadatos reales de
   /api/tracks). Sin álbum, cada canción es su propio lanzamiento de
   1 canción, con su título como nombre. El año solo se toma si el
   track lo trae (la API actual no lo devuelve: no se inventa). */
function groupReleases(artistTracks) {
  const byAlbum = new Map();
  const singles = [];
  (artistTracks || []).forEach((t) => {
    const album = (t.album || '').trim();
    if (!album) { singles.push(t); return; }
    const key = album.toLowerCase();
    if (!byAlbum.has(key)) byAlbum.set(key, { name: album, tracks: [] });
    byAlbum.get(key).tracks.push(t);
  });
  const releases = [...byAlbum.values()].map((g) => toRelease(g.name, g.tracks));
  singles.forEach((t) => releases.push(toRelease(t.title, [t])));
  releases.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return releases;
}
function toRelease(name, releaseTracks) {
  const totalSeconds = releaseTracks.reduce((acc, t) => acc + (Number(t.duration) || 0), 0);
  const withYear = releaseTracks.find((t) => t.year || (t.date && String(t.date).slice(0, 4)));
  const year = withYear ? String(withYear.year || String(withYear.date).slice(0, 4)) : null;
  return {
    name,
    type: classifyRelease(releaseTracks.length, totalSeconds),
    tracks: releaseTracks,
    trackCount: releaseTracks.length,
    totalSeconds,
    year,
    coverTrack: releaseTracks[0],
  };
}

/* ---------- Almacenamiento local ---------- */
const LS = { favs: 'musics.favs', history: 'musics.history', playlists: 'musics.playlists', collab: 'musics.collab', radio: 'musics.radioPlayed', guest: 'musics.guest' };
function lsRead(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
  catch { return fallback; }
}
function lsWrite(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* almacenamiento no disponible */ }
}
let favs = lsRead(LS.favs, []);
let history = lsRead(LS.history, []);
let playlists = lsRead(LS.playlists, []);
let collabIds = lsRead(LS.collab, null); // null = aún no inicializada
let guest = lsRead(LS.guest, null); // { guestToken, roomCode, nickname, guestId } o null
const isGuestMode = () => !!guest;

/* ---------- Estado ---------- */
let tracks = [];
let me = null;
let currentId = null;
let currentTrack = null;
let queue = [];
let queuePos = -1;
let shuffle = false;
let repeatMode = 0; // 0 apagado, 1 todo, 2 una
let radioGenre = null; // nombre de la estación en vivo sonando (o null)
let liveStation = null; // estación real de Radio Browser sonando (o null)
let currentView = 'inicio';
let searchFilter = 'todo';
let selectedGenre = '';
let myRequests = []; // mis solicitudes de descarga (GET /api/download-requests)
let openPlaylistId = null;
let currentArtist = '';
let openRelease = null; // lanzamiento abierto en la vista de artista
let lyricsState = { lines: [], timed: false, trackId: null, activeIdx: -1, loading: false };
let sleepTimerId = null;
let sleepIntervalId = null;
let sleepUntil = null;
let blobUrls = {};
const OFFLINE_CACHE = 'musics-offline-v1';
const FRIENDS = [
  { name: 'Ana', note: 'Escuchando rock clásico' },
  { name: 'Bruno', note: 'Escuchando pop en español' },
  { name: 'Carla', note: 'Escuchando jazz' },
  { name: 'Diego', note: 'Escuchando electrónica' },
];
const COLLAB_MEMBERS = ['Ana', 'Bruno', 'Carla', 'Diego'];

/* ---------- API ---------- */
async function api(path, opts) {
  const o = opts || {};
  const headers = {};
  if (o.body) headers['Content-Type'] = 'application/json';
  // Sesión de invitado: el token viaja en header (nunca como cookie de sesión).
  if (guest && guest.guestToken) headers['X-Guest-Token'] = guest.guestToken;
  const r = await fetch('/api' + path, {
    method: o.method || 'GET',
    body: o.body,
    headers,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(data.error || data.message || ('Error ' + r.status));
    err.status = r.status;
    throw err;
  }
  return data;
}
const trackById = (id) => tracks.find((t) => String(t.id) === String(id));

/* ---------- Navegación ---------- */
const VIEWS = ['inicio', 'buscar', 'artista', 'descubrir', 'radio', 'playlists', 'favoritos', 'karaoke', 'reproductor', 'amigos', 'wrapped', 'perfil'];

/* Navegación solo con el flujo de la app: el botón "atrás" del sistema
   NO navega. Cada vista visitada se refleja en el hash de la URL con
   replaceState (nunca pushState), así no se crean entradas nuevas; y al
   entrar a la app se deja una entrada "trampa" en el historial: si el
   usuario pulsa atrás, el popstate la repone y restaura la vista actual,
   sin cambiar de vista, sin mostrar el login y sin salir de la app.
   navStack es la pila interna de vistas: solo ella mueve el regreso
   (botones "‹ Volver"). Al entrar se hace replaceState con la vista
   inicial; recargar con #/vista restaura esa vista. */
let navStack = ['inicio'];
let backTrapInstalled = false;
/* Deja el historial con [entrada base, trampa]: el próximo atrás cae en
   la trampa y el popstate la repone. Solo se instala una vez por entrada
   a la app; showLogin() la desactiva. */
function installBackTrap() {
  if (backTrapInstalled) return;
  backTrapInstalled = true;
  try {
    // Sin URL en las llamadas: se conserva la actual, que puede traer
    // #/vista para restaurar al entrar (el inicio la lee después).
    window.history.replaceState({ view: currentView }, '');
    window.history.pushState({ view: currentView, trap: true }, '');
  } catch { /* sin historial (p. ej. file://) */ }
}
// ---------- Actualización automática de la biblioteca ----------
// Cuando termina una descarga (desde el panel admin o al aprobar una
// solicitud), la canción nueva debe aparecer en la biblioteca sin
// recargar la página. La app consulta el estado de la descarga cada 5
// segundos y, cuando un trabajo pasa a "listo", vuelve a pedir la lista
// de canciones y re-renderiza solo la vista actual, sin cambiar de
// pantalla ni perder el scroll (no es showView: ese resetea el scroll y
// toca la pila de navegación). Si la descarga falla, no se refresca
// nada: el error se ve en la lista de solicitudes del usuario.
let lastDownloadJobId = null;
let lastDownloadJobStatus = null;
let downloadPollTimer = null;

// Re-renderiza solo la vista actual con la lista nueva. Las vistas que
// no dependen de las canciones (radio, amigos, wrapped, perfil,
// karaoke) no se tocan: en karaoke un re-render a mitad de canción
// podría mover la letra sincronizada.
function refreshTracksView() {
  if (currentView === 'inicio') renderHome();
  else if (currentView === 'buscar') { renderSearch(); refreshMyRequests(); }
  else if (currentView === 'artista') renderArtist();
  else if (currentView === 'playlists') renderPlaylists();
  else if (currentView === 'favoritos') renderFavsHistory();
  else if (currentView === 'descubrir') renderDiscover();
  else if (currentView === 'reproductor') { renderFullPlayer(); renderQueue(); }
}

async function pollDownloadStatus() {
  // Invitados: no tienen sesión de usuario (el endpoint pide login).
  if (isGuestMode() || !me || document.hidden) return;
  let status;
  try {
    status = await api('/downloads/status');
  } catch {
    return; // La sesión pudo expirar o el servidor no responder.
  }
  if (!status || !status.id || status.status === 'idle') return;
  const isNewJob = status.id !== lastDownloadJobId;
  if (!isNewJob && status.status === lastDownloadJobStatus) return;
  if (status.status === 'running') {
    // Un trabajo nuevo en curso (o uno anterior que sigue corriendo)
    // solo actualiza el recuerdo: nada que refrescar todavía.
    lastDownloadJobId = status.id;
    lastDownloadJobStatus = status.status;
    return;
  }
  // Solo al pasar a "listo" se refresca la biblioteca: al fallar, el
  // error se ve en "Mis solicitudes" (refreshMyRequests) y la lista no
  // cambia.
  if (status.status === 'done' && lastDownloadJobStatus !== 'done') {
    try {
      tracks = await api('/tracks');
    } catch {
      // Sin lista nueva no hay nada que refrescar.
    }
    refreshTracksView();
    refreshMyRequests();
  } else if (status.status === 'failed') {
    refreshMyRequests();
  }
  lastDownloadJobId = status.id;
  lastDownloadJobStatus = status.status;
}

function startDownloadPoll() {
  stopDownloadPoll();
  lastDownloadJobId = null;
  lastDownloadJobStatus = null;
  downloadPollTimer = setInterval(pollDownloadStatus, 5000);
}

function stopDownloadPoll() {
  if (downloadPollTimer) {
    clearInterval(downloadPollTimer);
    downloadPollTimer = null;
  }
}

function showView(name, opts) {
  if (VIEWS.indexOf(name) === -1) name = 'inicio';
  // Modo invitado: solo fiesta/karaoke y lo necesario para pedir canciones.
  if (isGuestMode() && ['playlists', 'favoritos', 'perfil', 'amigos', 'wrapped'].indexOf(name) !== -1) {
    name = 'karaoke';
  }
  const push = !opts || opts.push !== false;
  if (push && name !== currentView) {
    navStack.push(name);
  }
  // El hash siempre refleja la vista actual, sin crear entradas nuevas.
  try { window.history.replaceState({ view: name }, '', '#/' + name); } catch { /* sin historial (p. ej. file://) */ }
  currentView = name;
  VIEWS.forEach((v) => {
    const el = $('screen-' + v);
    if (el) el.classList.toggle('hidden', v !== name);
  });
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === name);
  });
  if (name === 'inicio') renderHome();
  if (name === 'buscar') { renderSearch(); refreshMyRequests(); }
  if (name === 'artista') renderArtist();
  if (name === 'playlists') renderPlaylists();
  if (name === 'karaoke') renderKaraoke();
  if (name === 'reproductor') { renderFullPlayer(); renderQueue(); }
  if (name === 'favoritos') renderFavsHistory();
  if (name === 'descubrir') renderDiscover();
  if (name === 'radio') loadRadioSections();
  if (name === 'amigos') renderFriends();
  if (name === 'wrapped') renderWrapped();
  if (name === 'perfil') renderProfile();
  $('main').scrollTop = 0;
  $('main').scrollLeft = 0; // nunca quedar corrido de lado al cambiar de vista
}
document.querySelectorAll('[data-nav]').forEach((b) => {
  b.addEventListener('click', () => showView(b.dataset.nav));
});

/* Atrás del sistema: no navega. Se ignora el evento, se restaura la
   vista actual (hash y trampa) y la app queda exactamente igual. Si se
   está en el login, no se hace nada: ahí el atrás se comporta normal. */
window.addEventListener('popstate', () => {
  if ($('app').classList.contains('hidden')) return;
  try {
    window.history.replaceState({ view: currentView }, '', '#/' + currentView);
    window.history.pushState({ view: currentView, trap: true }, '', '#/' + currentView);
  } catch { /* sin historial */ }
});

/* Volver desde el botón "‹ Volver" de cada vista secundaria: retrocede
   en la pila interna de la app, sin tocar el historial del navegador.
   Si no hay vista anterior, va a Inicio sin salir de la app. */
function goBack() {
  if (navStack.length > 1) {
    navStack.pop();
    showView(navStack[navStack.length - 1], { push: false });
  } else {
    showView('inicio', { push: false });
  }
}
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('.back-btn') : null;
  if (b) { e.preventDefault(); goBack(); }
});

/* Click en un nombre de artista (filas, tarjetas, reproductor, búsqueda):
   abre la página de artista. En captura para que no dispare el play de
   la tarjeta o la fila que lo contiene. */
document.addEventListener('click', (e) => {
  const el = e.target && e.target.closest ? e.target.closest('[data-artist]') : null;
  if (el && el.dataset.artist) {
    e.stopPropagation();
    e.preventDefault();
    showArtist(el.dataset.artist);
  }
}, true);

/* ---------- Listas de canciones (filas) ---------- */
function trackRowHTML(t, opts) {
  const o = opts || {};
  const isCurrent = String(t.id) === String(currentId);
  const isFav = favs.indexOf(String(t.id)) !== -1 || favs.indexOf(t.id) !== -1;
  const playedAt = o.playedAt ? '<span class="played-at">' + esc(fmtDateTime(o.playedAt)) + '</span>' : '';
  const extraBtn = o.removeBtn
    ? '<button class="row-btn" data-remove="' + esc(String(t.id)) + '" title="Quitar de la playlist" aria-label="Quitar de la playlist">' + icon('x') + '</button>'
    : '';
  // Los invitados no tienen favoritos: no se les muestra el corazón.
  const favBtnHtml = isGuestMode() ? '' :
    '<button class="row-btn' + (isFav ? ' faved' : '') + '" data-fav="' + esc(String(t.id)) + '" title="Favorito" aria-label="Favorito">' + icon('heart') + '</button>';
  const artistLink = t.artist
    ? '<button type="button" class="artist-link" data-artist="' + esc(t.artist) + '">' + esc(t.artist) + '</button>'
    : 'Artista desconocido';
  return '<li data-id="' + esc(String(t.id)) + '" class="' + (isCurrent ? 'playing' : '') + '">' +
    coverHTML(t, 'thumb') +
    '<span class="meta"><span class="t">' + esc(t.title) + '</span><br>' +
    '<span class="s">' + artistLink + (t.album ? ' · ' + esc(t.album) : '') + '</span></span>' +
    playedAt + formatBadge(t) +
    '<span class="d">' + esc(fmt(t.duration)) + '</span>' +
    favBtnHtml +
    extraBtn +
    '</li>';
}
function bindTrackList(ul, onPlay) {
  if (!ul) return;
  ul.addEventListener('click', (e) => {
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) { e.stopPropagation(); toggleFav(favBtn.dataset.fav); return; }
    const rmBtn = e.target.closest('[data-remove]');
    if (rmBtn) { e.stopPropagation(); removeFromPlaylist(rmBtn.dataset.remove); return; }
    const li = e.target.closest('li[data-id]');
    if (li && onPlay) onPlay(li.dataset.id);
  });
}
function playFromList(id, list) {
  const ids = (list || tracks).map((t) => String(t.id));
  playTrack(id, { queueIds: ids });
}

/* ---------- Favoritos e historial ---------- */
function isFav(id) {
  return favs.some((f) => String(f) === String(id));
}
function toggleFav(id) {
  if (isGuestMode()) return; // los invitados no tienen favoritos
  const key = String(id);
  if (isFav(key)) favs = favs.filter((f) => String(f) !== key);
  else favs.push(key);
  lsWrite(LS.favs, favs);
  updateFavButtons();
  if (currentView === 'favoritos') renderFavsHistory();
  if (currentView === 'inicio') renderHome();
  if (currentView === 'buscar') renderSearch();
}
function pushHistory(t) {
  history.unshift({ id: t.id, title: t.title, artist: t.artist, album: t.album, genre: t.genre, duration: t.duration, playedAt: new Date().toISOString() });
  if (history.length > 50) history.length = 50;
  lsWrite(LS.history, history);
}
function updateFavButtons() {
  document.querySelectorAll('[data-fav]').forEach((b) => {
    b.classList.toggle('faved', isFav(b.dataset.fav));
  });
  const barFav = $('barFav');
  if (barFav) barFav.classList.toggle('faved', currentId != null && isFav(currentId));
}
function renderFavsHistory() {
  const favTracks = favs.map(trackById).filter(Boolean);
  $('favList').innerHTML = favTracks.map((t) => trackRowHTML(t)).join('');
  $('favEmpty').classList.toggle('hidden', favTracks.length > 0);
  $('historyList').innerHTML = history.map((h) => {
    const t = trackById(h.id) || h;
    return trackRowHTML(t, { playedAt: h.playedAt });
  }).join('');
  $('historyEmpty').classList.toggle('hidden', history.length > 0);
}

/* ---------- Inicio ---------- */
function dailyMixes() {
  const seed = hashStr(todayKey());
  const all = seededShuffle(tracks, seed);
  const mixes = [{ name: 'Mix del día', desc: 'Tu mezcla diaria', ids: all.slice(0, 12).map((t) => t.id) }];
  const genres = [...new Set(tracks.map((t) => (t.genre || '').trim()).filter(Boolean))];
  genres.slice(0, 2).forEach((g) => {
    const list = seededShuffle(tracks.filter((t) => (t.genre || '') === g), hashStr(todayKey() + g));
    if (list.length) mixes.push({ name: 'Mix ' + g, desc: 'Solo ' + g.toLowerCase(), ids: list.slice(0, 12).map((t) => t.id) });
  });
  return mixes;
}
function mixCardHTML(mix, idx) {
  return '<button class="card mix-card" data-mix="' + idx + '">' +
    '<span class="cover" style="background:' + gradientFor(mix.name) + '"><span aria-hidden="true">' +
    esc(mix.name.charAt(0)) + '</span></span>' +
    '<span class="card-title">' + esc(mix.name) + '</span><br>' +
    '<span class="card-sub">' + esc(mix.desc) + ' · ' + mix.ids.length + ' canciones</span>' +
    '</button>';
}
function bindMixCards(container, mixes) {
  container.querySelectorAll('[data-mix]').forEach((b) => {
    b.addEventListener('click', () => {
      const mix = mixes[Number(b.dataset.mix)];
      if (mix && mix.ids.length) playTrack(mix.ids[0], { queueIds: mix.ids });
    });
  });
}
function renderHome() {
  const recentIds = [];
  history.forEach((h) => {
    const k = String(h.id);
    if (recentIds.indexOf(k) === -1) recentIds.push(k);
  });
  const recent = recentIds.slice(0, 8).map(trackById).filter(Boolean);
  $('recentRow').innerHTML = recent.map((t) =>
    '<button class="card" data-play="' + esc(String(t.id)) + '">' + coverHTML(t, '') +
    '<span class="card-title">' + esc(t.title) + '</span><br>' +
    '<span class="card-sub artist-link" data-artist="' + esc(t.artist || '') + '">' + esc(t.artist || 'Artista desconocido') + '</span></button>').join('');
  $('recentEmpty').classList.toggle('hidden', recent.length > 0);
  $('libraryGrid').innerHTML = tracks.map((t) =>
    '<button class="card" data-play="' + esc(String(t.id)) + '">' + coverHTML(t, '') +
    '<span class="card-title">' + esc(t.title) + '</span><br>' +
    '<span class="card-sub artist-link" data-artist="' + esc(t.artist || '') + '">' + esc(t.artist || 'Artista desconocido') + '</span><br>' +
    '<span class="card-sub">' + esc(fmt(t.duration)) + '</span> ' + formatBadge(t) + '</button>').join('');
  $('libraryEmpty').classList.toggle('hidden', tracks.length > 0);
  const mixes = dailyMixes();
  $('homeMixes').innerHTML = mixes.map((m, i) => mixCardHTML(m, i)).join('');
  bindMixCards($('homeMixes'), mixes);
  document.querySelectorAll('#recentRow [data-play], #libraryGrid [data-play]').forEach((b) => {
    b.addEventListener('click', () => playFromList(b.dataset.play, tracks));
  });
}

/* ---------- Búsqueda ---------- */
function allGenres() {
  return [...new Set(tracks.map((t) => (t.genre || '').trim()).filter(Boolean))].sort();
}
function renderSearch() {
  $('genreChips').innerHTML = allGenres().map((g) =>
    '<button class="chip' + (selectedGenre === g ? ' active' : '') + '" data-genre="' + esc(g) + '">' + esc(g) + '</button>').join('');
  $('genreChips').querySelectorAll('[data-genre]').forEach((b) => {
    b.addEventListener('click', () => {
      selectedGenre = selectedGenre === b.dataset.genre ? '' : b.dataset.genre;
      renderSearch();
    });
  });
  const q = ($('searchInput').value || '').trim().toLowerCase();
  let results = tracks;
  if (selectedGenre) results = results.filter((t) => (t.genre || '') === selectedGenre);
  if (q) {
    results = results.filter((t) => {
      const title = (t.title || '').toLowerCase();
      const artist = (t.artist || '').toLowerCase();
      const album = (t.album || '').toLowerCase();
      const genre = (t.genre || '').toLowerCase();
      if (searchFilter === 'artista') return artist.includes(q);
      if (searchFilter === 'album') return album.includes(q);
      if (searchFilter === 'genero') return genre.includes(q);
      return title.includes(q) || artist.includes(q) || album.includes(q) || genre.includes(q);
    });
  }
  $('searchResults').innerHTML = results.map((t) => trackRowHTML(t)).join('');
  // Sin resultados y con al menos 3 caracteres: se ofrece pedir la
  // descarga (los invitados no piden descargas). El texto buscado se
  // pone con textContent, nunca con innerHTML.
  const rawQuery = ($('searchInput').value || '').trim();
  const showRequestCard = !isGuestMode() && rawQuery.length >= 3 && results.length === 0;
  $('searchEmpty').classList.toggle('hidden', results.length > 0 || showRequestCard);
  $('requestNotFound').classList.toggle('hidden', !showRequestCard);
  if (showRequestCard) {
    $('requestQuery').textContent = rawQuery;
    $('requestMsg').textContent = '';
  }
  renderMyRequests();
  // Artistas que coinciden con la búsqueda: click -> página de artista.
  const artistNames = [];
  tracks.forEach((t) => {
    const a = (t.artist || '').trim();
    if (!a) return;
    if (artistNames.indexOf(a) !== -1) return;
    if (!q && searchFilter !== 'artista') return;
    if (q && !a.toLowerCase().includes(q)) return;
    artistNames.push(a);
  });
  artistNames.sort((a, b) => a.localeCompare(b, 'es'));
  $('searchArtistsTitle').classList.toggle('hidden', !artistNames.length);
  $('searchArtists').innerHTML = artistNames.map((a) => {
    const n = tracks.filter((t) => (t.artist || '').trim() === a).length;
    return '<button class="card" data-artist="' + esc(a) + '">' +
      '<span class="cover" style="background:' + gradientFor(a) + '"><span aria-hidden="true">' +
      esc(a.charAt(0).toUpperCase()) + '</span></span>' +
      '<span class="card-title">' + esc(a) + '</span><br>' +
      '<span class="card-sub">' + n + (n === 1 ? ' canción' : ' canciones') + '</span></button>';
  }).join('');
}

/* ---------- Solicitudes de descarga ---------- */
const REQUEST_STATUS_LABELS = {
  pending: 'Pendiente',
  approved: 'Aprobada, descargando…',
  rejected: 'Rechazada',
  done: 'Lista',
  failed: 'Falló',
};
const requestStatusLabel = (r) => REQUEST_STATUS_LABELS[r.status] || r.status;

// Lista de mis solicitudes en la vista Búsqueda (estado, herramienta y
// fecha). Todo con esc(), como el resto de las listas.
function renderMyRequests() {
  const list = $('myRequests');
  const show = !isGuestMode() && myRequests.length > 0;
  $('myRequestsTitle').classList.toggle('hidden', !show);
  if (!show) { list.innerHTML = ''; return; }
  list.innerHTML = myRequests.map((r) => {
    const detail = esc(r.tool) + ' · ' + esc(fmtDate(new Date(r.created_at).toISOString()))
      + (r.status === 'failed' && r.error ? ' · ' + esc(r.error) : '');
    return '<li><span class="meta"><span class="t">' + esc(r.query) + '</span><br>' +
      '<span class="s">' + detail + '</span></span>' +
      '<span class="badge">' + esc(requestStatusLabel(r)) + '</span></li>';
  }).join('');
}

// Trae mis solicitudes del servidor y actualiza la lista. Solo para
// usuarios logueados: los invitados no piden descargas.
async function refreshMyRequests() {
  if (isGuestMode()) { myRequests = []; renderMyRequests(); return; }
  try {
    const data = await api('/download-requests');
    myRequests = Array.isArray(data) ? data : [];
  } catch {
    myRequests = [];
  }
  if (currentView === 'buscar') renderMyRequests();
}

// Pedir la descarga de lo que se buscó y no está en la biblioteca.
// Si quien pide es admin, la descarga arranca enseguida; si no, la
// solicitud queda pendiente hasta que el admin la apruebe.
async function requestDownload() {
  const query = ($('searchInput').value || '').trim();
  const btn = $('requestDownloadBtn');
  const msgEl = $('requestMsg');
  if (query.length < 3) {
    msgEl.textContent = 'Escribí al menos 3 caracteres para buscar.';
    return;
  }
  btn.disabled = true;
  msgEl.textContent = 'Enviando solicitud…';
  try {
    const r = await api('/download-requests', {
      method: 'POST',
      body: JSON.stringify({ query, tool: $('requestTool').value }),
    });
    msgEl.textContent = r.status === 'approved'
      ? 'Se está descargando. Aparecerá en tu biblioteca cuando termine.'
      : 'Solicitud enviada, esperando aprobación del admin.';
    await refreshMyRequests();
  } catch (err) {
    msgEl.textContent = err.message || 'No se pudo enviar la solicitud.';
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Página de artista ---------- */
function artistTracks(name) {
  return tracks.filter((t) => (t.artist || '').trim() === (name || '').trim());
}
function showArtist(name) {
  currentArtist = (name || '').trim();
  openRelease = null;
  showView('artista');
}
function releaseMetaText(r) {
  return (r.year ? r.year + ' · ' : '') + r.trackCount + (r.trackCount === 1 ? ' canción' : ' canciones') + ' · ' + fmt(r.totalSeconds);
}
function renderArtist() {
  const name = currentArtist;
  const list = name ? artistTracks(name) : [];
  const releases = groupReleases(list);
  $('artistCover').style.background = gradientFor(name || '?');
  $('artistCover').textContent = name ? name.charAt(0).toUpperCase() : '?';
  $('artistName').textContent = name || 'Artista';
  $('artistMeta').textContent = list.length + (list.length === 1 ? ' canción' : ' canciones') + ' · ' + releases.length + (releases.length === 1 ? ' lanzamiento' : ' lanzamientos');
  $('artistPlayAllBtn').classList.toggle('hidden', !list.length || isGuestMode());
  $('artistEmpty').classList.toggle('hidden', list.length > 0);
  const sections = ['Álbum', 'EP', 'Sencillo'].map((type) => ({
    type,
    items: releases.filter((r) => r.type === type),
  })).filter((s) => s.items.length);
  $('artistSections').innerHTML = sections.map((s) =>
    '<h3>' + esc(RELEASE_TYPE_LABELS[s.type]) + '</h3>' +
    '<div class="cards">' + s.items.map((r) => {
      const idx = releases.indexOf(r);
      return '<button class="card" data-release="' + idx + '">' + coverHTML(r.coverTrack, '') +
        '<span class="card-title">' + esc(r.name) + '</span><br>' +
        '<span class="card-sub">' + esc(releaseMetaText(r)) + '</span><br>' +
        '<span class="card-tag">' + esc(r.type) + '</span></button>';
    }).join('') + '</div>').join('');
  $('artistSections').querySelectorAll('[data-release]').forEach((b) => {
    b.addEventListener('click', () => openArtistRelease(releases[Number(b.dataset.release)]));
  });
  // Si había un lanzamiento abierto, se mantiene al re-renderizar.
  if (openRelease) {
    const stillThere = releases.find((r) => r.name === openRelease.name && r.type === openRelease.type);
    if (stillThere) openArtistRelease(stillThere);
    else { openRelease = null; $('artistReleaseDetail').classList.add('hidden'); }
  } else {
    $('artistReleaseDetail').classList.add('hidden');
  }
}
function openArtistRelease(release) {
  openRelease = release;
  $('artistReleaseName').textContent = release.name;
  $('artistReleaseMeta').textContent = release.type + ' · ' + releaseMetaText(release);
  $('artistReleaseTracks').innerHTML = release.tracks.map((t) => trackRowHTML(t)).join('');
  $('artistReleaseMsg').textContent = '';
  // La cola de fiesta solo existe si hay sala activa (usuario o invitado).
  $('artistReleasePartyBtn').classList.toggle('hidden', !party);
  // Los invitados no reproducen audio en su dispositivo.
  $('artistReleasePlayBtn').classList.toggle('hidden', isGuestMode());
  $('artistReleaseDetail').classList.remove('hidden');
  $('artistReleaseDetail').scrollIntoView({ block: 'start' });
}
async function addReleaseToParty(release) {
  if (!party || !release) return;
  const btn = $('artistReleasePartyBtn');
  btn.disabled = true;
  try {
    for (const t of release.tracks) {
      const data = await api('/rooms/' + encodeURIComponent(party.code) + '/queue', {
        method: 'POST',
        body: JSON.stringify({ trackId: t.id }),
      });
      party = data.room;
    }
    renderParty();
    const msgEl = $('artistReleaseMsg');
    msgEl.classList.remove('err');
    msgEl.textContent = 'Se agregaron ' + release.tracks.length + (release.tracks.length === 1 ? ' canción' : ' canciones') + ' a la cola de la fiesta.';
  } catch (err) {
    const msgEl = $('artistReleaseMsg');
    msgEl.classList.add('err');
    msgEl.textContent = err.message || 'No se pudo agregar a la cola de fiesta.';
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Playlists (locales) ---------- */
function savePlaylists() { lsWrite(LS.playlists, playlists); }
function renderPlaylists() {
  $('playlistDetail').classList.add('hidden');
  $('playlistGrid').classList.remove('hidden');
  $('playlistGrid').innerHTML = playlists.map((p) =>
    '<button class="card" data-pl="' + esc(p.id) + '">' +
    '<span class="cover" style="background:' + gradientFor(p.name) + '"><span aria-hidden="true">' +
    esc(p.name.charAt(0).toUpperCase()) + '</span></span>' +
    '<span class="card-title">' + esc(p.name) + '</span><br>' +
    '<span class="card-sub">' + p.trackIds.length + ' canciones · local</span></button>').join('');
  if (!playlists.length) {
    $('playlistGrid').innerHTML = '<p class="muted">No tenés playlists todavía. Creá una arriba.</p>';
  }
  $('playlistGrid').querySelectorAll('[data-pl]').forEach((b) => {
    b.addEventListener('click', () => openPlaylist(b.dataset.pl));
  });
}
function openPlaylist(id) {
  const p = playlists.find((x) => x.id === id);
  if (!p) return;
  openPlaylistId = id;
  $('playlistGrid').classList.add('hidden');
  $('playlistDetail').classList.remove('hidden');
  $('playlistDetailName').textContent = p.name;
  $('playlistDetailMeta').textContent = p.trackIds.length + ' canciones · playlist local (solo en este navegador)';
  const inList = p.trackIds.map(trackById).filter(Boolean);
  $('playlistTracks').innerHTML = inList.map((t) => trackRowHTML(t, { removeBtn: true })).join('') ||
    '<p class="muted">Playlist vacía. Agregá canciones con el selector de abajo.</p>';
  const sel = $('addTrackSelect');
  sel.innerHTML = tracks.filter((t) => p.trackIds.indexOf(String(t.id)) === -1 && p.trackIds.indexOf(t.id) === -1)
    .map((t) => '<option value="' + esc(String(t.id)) + '">' + esc(t.title) + ' — ' + esc(t.artist || 'Artista desconocido') + '</option>').join('');
  sel.disabled = !sel.options.length;
}
function removeFromPlaylist(id) {
  const p = playlists.find((x) => x.id === openPlaylistId);
  if (!p) return;
  p.trackIds = p.trackIds.filter((x) => String(x) !== String(id));
  savePlaylists();
  openPlaylist(openPlaylistId);
}

/* ---------- Karaoke ---------- */
function parseLyrics(raw) {
  const text = String(raw || '');
  const lines = [];
  let timed = false;
  text.split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (m) {
      timed = true;
      lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3] || '' });
    } else if (line.trim() !== '') {
      lines.push({ t: null, text: line.trim() });
    }
  });
  return { lines, timed: timed && lines.some((l) => l.t !== null) };
}
function duoAssignment(idx, text) {
  const low = String(text || '').toLowerCase();
  if (idx % 4 === 3 || low.includes('estribillo') || low.includes('coro')) {
    return { who: '¡Juntos!', cls: 'duo-together', key: 'together' };
  }
  if (idx % 2 === 0) return { who: 'Tú', cls: 'duo-you', key: 'you' };
  return { who: $('duoPartner').value, cls: 'duo-partner', key: 'partner' };
}
async function loadLyrics(track) {
  lyricsState = { lines: [], timed: false, trackId: track ? track.id : null, activeIdx: -1, loading: true };
  const box = $('lyricsBox');
  const pbox = $('playerLyricsBox');
  if (!track) {
    lyricsState.loading = false;
    $('karaokeTrack').textContent = 'Elegí una canción para ver su letra.';
    box.innerHTML = '<p class="muted">Sin canción en reproducción.</p>';
    renderPlayerLyrics();
    $('duoTurn').classList.add('hidden');
    return;
  }
  $('karaokeTrack').textContent = track.title + ' — ' + (track.artist || 'Artista desconocido');
  box.innerHTML = '<p class="muted">Cargando letra…</p>';
  if (pbox) pbox.innerHTML = '<p class="muted">Cargando letra…</p>';
  try {
    const detail = await api('/tracks/' + encodeURIComponent(String(track.id)));
    const parsed = parseLyrics(detail.lyrics);
    lyricsState.lines = parsed.lines;
    lyricsState.timed = parsed.timed;
    lyricsState.loading = false;
    renderLyrics();
    renderPlayerLyrics();
  } catch {
    lyricsState.loading = false;
    box.innerHTML = '<p class="muted">No se pudo cargar la letra.</p>';
    if (pbox) pbox.innerHTML = '<p class="muted">No se pudo cargar la letra.</p>';
  }
}
// Renderiza las líneas de lyricsState en una caja de letra. opts.duo
// agrega las etiquetas de Dúo (solo Karaoke); opts.seekable marca las
// líneas con tiempo para tocar y saltar (solo Reproductor). La letra es
// la misma en ambas cajas: Karaoke y Reproductor comparten lyricsState.
function renderLyricsInto(box, opts) {
  if (!box) return;
  const o = opts || {};
  if (!lyricsState.lines.length) {
    box.innerHTML = '<p>' + (lyricsState.loading ? 'Cargando letra…' : 'Sin letra disponible para esta canción.') + '</p>';
    return;
  }
  const duo = !!o.duo && $('duoToggle').checked;
  box.innerHTML = lyricsState.lines.map((l, i) => {
    const a = duo ? duoAssignment(i, l.text) : null;
    const seek = o.seekable && l.t != null ? ' data-t="' + l.t + '"' : '';
    return '<div class="line' + (a ? ' ' + a.cls : '') + (seek ? ' seekable' : '') + '" data-idx="' + i + '"' + seek + '>' +
      (a ? '<span class="who">' + esc(a.who) + '</span>' : '') +
      '<span>' + esc(l.text || '…') + '</span></div>';
  }).join('');
  // Si ya había una línea activa (p. ej. al cambiar de vista), que la
  // caja recién renderizada la muestre resaltada sin esperar al próximo
  // timeupdate.
  if (lyricsState.activeIdx >= 0) {
    box.querySelectorAll('.line').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.idx) === lyricsState.activeIdx);
    });
  }
}
function renderLyrics() {
  renderLyricsInto($('lyricsBox'), { duo: true });
  if (!lyricsState.timed || !$('duoToggle').checked) $('duoTurn').classList.add('hidden');
  lyricsState.activeIdx = -1;
}
// Letra en el Reproductor: misma letra sincronizada que en Karaoke,
// sin etiquetas de Dúo. Sin canción, invita a elegir una.
function renderPlayerLyrics() {
  const box = $('playerLyricsBox');
  if (!box) return;
  if (!currentTrack) {
    box.innerHTML = '<p class="muted">Elegí una canción para ver su letra.</p>';
    return;
  }
  renderLyricsInto(box, { seekable: true });
}
function highlightLyricsBox(box, idx, visible) {
  if (!box || !visible) return;
  box.querySelectorAll('.line').forEach((el) => {
    el.classList.toggle('active', Number(el.dataset.idx) === idx);
  });
  const active = box.querySelector('.line.active');
  if (active) active.scrollIntoView({ block: 'center' });
}
// Resalta la línea actual en cada caja de letra visible (Karaoke y
// Reproductor): la línea sigue a la reproducción en ambas.
function updateLyricsHighlight() {
  if (!lyricsState.timed || !lyricsState.lines.length) return;
  const now = audio.currentTime || 0;
  let idx = -1;
  lyricsState.lines.forEach((l, i) => { if (l.t != null && l.t <= now) idx = i; });
  if (idx === lyricsState.activeIdx) return;
  lyricsState.activeIdx = idx;
  highlightLyricsBox($('lyricsBox'), idx, currentView === 'karaoke');
  highlightLyricsBox($('playerLyricsBox'), idx, currentView === 'reproductor');
  const turn = $('duoTurn');
  if (currentView === 'karaoke' && $('duoToggle').checked && idx >= 0) {
    const a = duoAssignment(idx, lyricsState.lines[idx].text);
    turn.textContent = 'Turno: ' + a.who;
    turn.classList.remove('hidden', 'you', 'partner', 'together');
    turn.classList.add(a.key);
  } else {
    turn.classList.add('hidden');
  }
}
function renderKaraoke() {
  renderParty();
  if (lyricsState.trackId !== (currentTrack && currentTrack.id)) {
    loadLyrics(currentTrack);
  } else {
    renderLyrics();
  }
}

/* ---------- Fiesta: salas de karaoke con cola e invitados ---------- */
// Sin WebSocket: el estado se sondea cada 3 s (ver README). Cuando cambia
// la canción actual, cada dispositivo carga esa canción y su letra; la
// reproducción es por dispositivo, no hay sincronización de audio exacta.
const PARTY_POLL_MS = 3000;
let party = null; // estado público de la sala o null si no hay sala
let partyPollId = null;
let partyCurrentTrackId = null;

function applyGuestMode() {
  const guestMode = isGuestMode();
  $('guestBadge').textContent = guestMode ? 'Invitado: ' + guest.nickname : '';
  $('guestBadge').classList.toggle('hidden', !guestMode);
  $('guestExitBtn').classList.toggle('hidden', !guestMode);
  $('adminBtn').classList.toggle('hidden', guestMode || !(me && me.role === 'admin'));
  document.querySelectorAll('[data-nav="playlists"], [data-nav="favoritos"], [data-nav="perfil"]').forEach((b) => {
    b.classList.toggle('hidden', guestMode);
  });
  const note = $('partyGuestNote');
  if (note) {
    note.textContent = guestMode ? 'Estás como invitado: ' + guest.nickname + ' (solo podés pedir canciones)' : '';
    note.classList.toggle('hidden', !guestMode);
  }
}

function amPartyHost() {
  return !!party && !!me && party.hostUserId === me.id;
}

function setPartyMsg(text) {
  const msg = $('partyMsg');
  if (msg) msg.textContent = text || '';
}

function fillPartyAddSelect() {
  const sel = $('partyAddSelect');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = tracks.map((t) =>
    '<option value="' + esc(String(t.id)) + '">' + esc(t.title) + ' — ' + esc(t.artist || 'Artista desconocido') + '</option>').join('');
  if (prev && tracks.some((t) => String(t.id) === prev)) sel.value = prev;
  sel.disabled = !tracks.length;
}

function renderParty() {
  const setup = $('partySetup');
  const roomBox = $('partyRoom');
  const shareBox = $('partyShare');
  if (!party) {
    if (setup) setup.classList.remove('hidden');
    if (roomBox) roomBox.classList.add('hidden');
    if (shareBox) shareBox.classList.add('hidden');
    return;
  }
  if (setup) setup.classList.add('hidden');
  if (roomBox) roomBox.classList.remove('hidden');
  if (shareBox) shareBox.classList.remove('hidden');
  $('partyRoomName').textContent = party.name;
  $('partyRoomCode').textContent = 'Código: ' + party.code;
  const status = $('partyRoomStatus');
  status.textContent = party.status === 'open' ? 'Abierta' : 'Cerrada';
  $('roomCodeDisplay').textContent = party.code;
  $('roomShareLink').value = window.location.origin + window.location.pathname + '?room=' + party.code;
  const host = amPartyHost() && party.status === 'open';
  $('partyMembers').innerHTML = party.members.map((m) => {
    const tags = (m.isHost ? ' <span class="tag tag-host">Anfitrión</span>' : '') +
      (m.isGuest ? ' <span class="tag tag-guest">Invitado</span>' : '');
    const kick = host && !m.isHost
      ? ' <button class="row-btn" data-kick="' + esc(m.id) + '" title="Sacar de la sala" aria-label="Sacar a ' + esc(m.name) + '">' + icon('x') + '</button>'
      : '';
    return '<li><span class="avatar" aria-hidden="true">' + esc(m.name.charAt(0).toUpperCase()) + '</span>' +
      '<span><strong>' + esc(m.name) + '</strong>' + tags + '</span>' + kick + '</li>';
  }).join('');
  const cur = party.current;
  $('partyCurrent').textContent = cur
    ? cur.title + ' — ' + (cur.artist || 'Artista desconocido') + ' (la pidió ' + cur.requestedBy + ')'
    : 'Todavía no suena nada. El anfitrión avanza la cola con "Siguiente canción".';
  $('partyQueue').innerHTML = party.queue.map((q) =>
    '<li><strong>' + esc(q.title) + '</strong> — ' + esc(q.artist || 'Artista desconocido') +
    ' <span class="req">· la pidió ' + esc(q.requestedBy) + (q.requestedByGuest ? ' (invitado)' : '') + '</span></li>').join('');
  $('partyQueueEmpty').classList.toggle('hidden', party.queue.length > 0);
  $('partyNextBtn').classList.toggle('hidden', !host);
  $('partyCloseBtn').classList.toggle('hidden', !host);
  fillPartyAddSelect();
}

async function refreshParty() {
  if (!party) return;
  const code = party.code;
  let state;
  try {
    state = await api('/rooms/' + encodeURIComponent(code));
  } catch (err) {
    // 401 (invitado con token invalidado: sala cerrada) o 404: la fiesta terminó.
    stopPartyPolling();
    const wasGuest = isGuestMode();
    party = null;
    partyCurrentTrackId = null;
    renderParty();
    setPartyMsg('La sala se cerró o ya no existe.');
    if (wasGuest) exitGuest();
    return;
  }
  const wasClosed = party.status === 'closed';
  party = state;
  renderParty();
  if (party.status === 'closed' || wasClosed) {
    stopPartyPolling();
    setPartyMsg('La sala se cerró.');
    if (isGuestMode()) exitGuest();
    return;
  }
  const curId = party.current ? String(party.current.trackId) : null;
  if (curId && curId !== partyCurrentTrackId) {
    partyCurrentTrackId = curId;
    const t = trackById(curId);
    if (t) {
      if (isGuestMode()) {
        // El invitado ve la letra de lo que suena, sin reproducir audio.
        loadLyrics(t);
      } else {
        playTrack(curId, { queueIds: party.queue.map((q) => String(q.trackId)) });
      }
    }
  } else if (!curId) {
    partyCurrentTrackId = null;
  }
}

function startPartyPolling() {
  stopPartyPolling();
  partyPollId = setInterval(refreshParty, PARTY_POLL_MS);
}

function stopPartyPolling() {
  if (partyPollId) { clearInterval(partyPollId); partyPollId = null; }
}

function joinPartyState(room) {
  party = room;
  partyCurrentTrackId = party.current ? String(party.current.trackId) : null;
  setPartyMsg('');
  renderParty();
  startPartyPolling();
  showView('karaoke');
}

// Entrar como invitado (desde el login o desde la vista Karaoke).
// Si había una sesión de usuario, se cierra: un dispositivo es invitado
// o usuario, no los dos a la vez.
async function enterAsGuest(code, nickname) {
  const data = await api('/rooms/guest-join', {
    method: 'POST',
    body: JSON.stringify({ code, nickname }),
  });
  if (me) {
    await api('/logout', { method: 'POST' }).catch(() => {});
    me = null;
  }
  guest = { guestToken: data.guestToken, guestId: data.guestId, roomCode: data.room.code, nickname };
  lsWrite(LS.guest, guest);
  stopPartyPolling();
  audio.pause();
  audio.removeAttribute('src');
  currentId = null;
  currentTrack = null;
  await showApp();
  joinPartyState(data.room);
}

function exitGuest() {
  stopPartyPolling();
  party = null;
  partyCurrentTrackId = null;
  guest = null;
  lsWrite(LS.guest, null);
  audio.pause();
  audio.removeAttribute('src');
  clearSleep();
  currentId = null;
  currentTrack = null;
  queue = [];
  queuePos = -1;
  radioGenre = null;
  liveStation = null;
  showLogin();
  applyGuestMode();
}

/* ---------- Fiesta: eventos ---------- */
$('createRoomForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('roomName').value.trim();
  if (!name) { setPartyMsg('Poné un nombre para la sala.'); return; }
  try {
    const room = await api('/rooms', { method: 'POST', body: JSON.stringify({ name }) });
    $('roomName').value = '';
    joinPartyState(room);
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo crear la sala.');
  }
});
$('joinRoomForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('joinCode').value.trim();
  if (!code) { setPartyMsg('Poné el código de la sala.'); return; }
  try {
    const room = await api('/rooms/join', { method: 'POST', body: JSON.stringify({ code }) });
    $('joinCode').value = '';
    joinPartyState(room);
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo entrar a la sala.');
  }
});
$('guestJoinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await enterAsGuest($('guestCode').value.trim(), $('guestNickname').value.trim());
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo entrar como invitado.');
  }
});
$('partyAddBtn').addEventListener('click', async () => {
  if (!party) return;
  const trackId = $('partyAddSelect').value;
  if (!trackId) return;
  try {
    const data = await api('/rooms/' + encodeURIComponent(party.code) + '/queue', {
      method: 'POST',
      body: JSON.stringify({ trackId }),
    });
    party = data.room;
    renderParty();
    setPartyMsg('');
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo agregar la canción.');
  }
});
$('partyNextBtn').addEventListener('click', async () => {
  if (!party) return;
  try {
    const data = await api('/rooms/' + encodeURIComponent(party.code) + '/next', { method: 'POST', body: JSON.stringify({}) });
    party = data.room;
    partyCurrentTrackId = null; // forzar la carga de la canción nueva
    await refreshParty();
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo avanzar la cola.');
  }
});
$('partyCloseBtn').addEventListener('click', async () => {
  if (!party) return;
  if (!window.confirm('¿Cerrar la sala "' + party.name + '"? Los invitados quedan afuera y la cola se pierde.')) return;
  try {
    await api('/rooms/' + encodeURIComponent(party.code) + '/close', { method: 'POST', body: JSON.stringify({}) });
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo cerrar la sala.');
    return;
  }
  stopPartyPolling();
  party = null;
  partyCurrentTrackId = null;
  renderParty();
  setPartyMsg('Sala cerrada.');
});
$('partyLeaveBtn').addEventListener('click', () => {
  if (isGuestMode()) { exitGuest(); return; }
  stopPartyPolling();
  party = null;
  partyCurrentTrackId = null;
  renderParty();
});
$('partyMembers').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-kick]');
  if (!btn || !party) return;
  try {
    party = await api('/rooms/' + encodeURIComponent(party.code) + '/kick', {
      method: 'POST',
      body: JSON.stringify({ memberId: btn.dataset.kick }),
    });
    renderParty();
  } catch (err) {
    setPartyMsg(err.message || 'No se pudo sacar a ese miembro.');
  }
});
$('copyRoomLinkBtn').addEventListener('click', async () => {
  const input = $('roomShareLink');
  try {
    await navigator.clipboard.writeText(input.value);
    $('copyRoomLinkBtn').textContent = 'Copiado';
    setTimeout(() => { $('copyRoomLinkBtn').textContent = 'Copiar link'; }, 2000);
  } catch {
    input.select();
    document.execCommand('copy');
  }
});

/* ---------- Descubrir ---------- */
function flowTracks() {
  return seededShuffle(tracks, hashStr('flow-' + todayKey())).slice(0, 12);
}
function topFromHistory(field) {
  const counts = {};
  history.forEach((h) => {
    const v = (h[field] || '').trim();
    if (v) counts[v] = (counts[v] || 0) + 1;
  });
  let best = ''; let bestN = 0;
  Object.keys(counts).forEach((k) => { if (counts[k] > bestN) { bestN = counts[k]; best = k; } });
  return best;
}
function renderDiscover() {
  const flow = flowTracks();
  $('flowList').innerHTML = flow.map((t) => trackRowHTML(t)).join('') ||
    '<p class="muted">Todavía no hay canciones en tu biblioteca.</p>';
  const mixes = dailyMixes();
  $('discoverMixes').innerHTML = mixes.map((m, i) => mixCardHTML(m, i)).join('');
  bindMixCards($('discoverMixes'), mixes);
  const topArtist = topFromHistory('artist') || (currentTrack && currentTrack.artist) || (tracks[0] && tracks[0].artist) || '';
  $('becauseTitle').textContent = topArtist ? 'Porque escuchaste a ' + topArtist : 'Porque escuchaste';
  let because = [];
  if (topArtist) {
    const topGenre = (tracks.find((t) => t.artist === topArtist) || {}).genre || (history.find((h) => h.artist === topArtist) || {}).genre || '';
    because = tracks.filter((t) => t.artist !== topArtist && topGenre && t.genre === topGenre).slice(0, 10);
    if (!because.length) because = tracks.filter((t) => t.artist !== topArtist).slice(0, 10);
  }
  $('becauseList').innerHTML = because.map((t) => trackRowHTML(t)).join('') ||
    '<p class="muted">Escuchá algo y te vamos a recomendar por acá.</p>';
  const refArtist = (currentTrack && currentTrack.artist) || topArtist;
  const refGenre = refArtist ? ((tracks.find((t) => t.artist === refArtist) || {}).genre || '') : '';
  const related = [...new Set(tracks.filter((t) => refGenre && t.genre === refGenre && t.artist !== refArtist).map((t) => t.artist))].slice(0, 6);
  $('relatedArtists').innerHTML = related.map((a) =>
    '<button class="card" data-artist="' + esc(a) + '">' +
    '<span class="cover" style="background:' + gradientFor(a) + '"><span aria-hidden="true">' + esc(a.charAt(0).toUpperCase()) + '</span></span>' +
    '<span class="card-title">' + esc(a) + '</span><br><span class="card-sub">' + esc(refGenre) + '</span></button>').join('') ||
    '<p class="muted">Todavía no hay artistas relacionados para mostrar.</p>';
  $('relatedArtists').querySelectorAll('[data-artist]').forEach((b) => {
    b.addEventListener('click', () => showArtist(b.dataset.artist));
  });
}

/* ---------- Radio en vivo (estaciones reales, Radio Browser) ----------
   Las estaciones vienen del servidor (GET /api/radio/top y
   /api/radio/stations), que hace de proxy con caché. El audio se
   reproduce directo desde la URL del stream: es en vivo, sin seek,
   sin descarga offline y sin cola (cuando termina, no avanza sola). */
let radioStations = { top: [], mexico: [], search: null }; // search null = sin búsqueda
let radioById = {};
let radioLoaded = false;

function stationSub(st) {
  const parts = [];
  if (st.country) parts.push(st.country);
  if (st.bitrate) parts.push(st.bitrate + ' kbps');
  if (st.tags && st.tags.length) parts.push(st.tags[0]);
  return parts.join(' · ') || 'Radio en vivo';
}
function renderStationGrid(el, stations) {
  const list = stations || [];
  list.forEach((st) => { radioById[st.id] = st; });
  el.innerHTML = list.map((st) => {
    const active = liveStation && liveStation.id === st.id;
    const cover = st.favicon
      ? '<span class="cover"><img src="' + esc(st.favicon) + '" alt="" loading="lazy" onerror="this.remove()"></span>'
      : '<span class="cover" style="background:' + gradientFor(st.name) + '"><span aria-hidden="true">' + icon('radio') + '</span></span>';
    return '<button class="card station-card" data-station-id="' + esc(st.id) + '">' + cover +
      '<span class="card-title">' + esc(st.name) + '</span><br>' +
      '<span class="card-sub">' + esc(stationSub(st)) + '</span><br>' +
      '<span class="live-dot">' + (active ? '● SONANDO EN VIVO' : 'EN VIVO') + '</span></button>';
  }).join('') || '<p class="muted">No hay estaciones para mostrar.</p>';
  el.querySelectorAll('[data-station-id]').forEach((b) => {
    b.addEventListener('click', () => {
      const st = radioById[b.dataset.stationId];
      if (st) playRadioStation(st);
    });
  });
}
function renderRadio() {
  const searching = radioStations.search !== null;
  $('radioTopTitle').textContent = searching ? 'Resultados' : 'Más escuchadas';
  $('radioMexicoSection').classList.toggle('hidden', searching);
  $('radioClearSearchBtn').classList.toggle('hidden', !searching);
  renderStationGrid($('stationGrid'), searching ? radioStations.search : radioStations.top);
  if (!searching) renderStationGrid($('mexicoGrid'), radioStations.mexico);
  $('radioNow').textContent = liveStation
    ? 'Sonando: ' + liveStation.name + (liveStation.country ? ' — ' + liveStation.country : '')
    : '';
}
async function loadRadioSections() {
  if (radioLoaded) { renderRadio(); return; }
  const msg = $('radioMsg');
  if (msg) msg.textContent = '';
  try {
    const [top, mx] = await Promise.all([
      api('/radio/top?limit=12'),
      api('/radio/stations?country=Mexico&limit=12'),
    ]);
    radioStations.top = top.stations || [];
    radioStations.mexico = mx.stations || [];
    radioLoaded = true;
  } catch {
    if (msg) msg.textContent = 'No se pudieron cargar las estaciones. Revisá tu conexión e intentá de nuevo.';
  }
  renderRadio();
}
$('radioSearchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('radioMsg');
  const name = $('radioSearchName').value.trim();
  const country = $('radioSearchCountry').value.trim();
  const tag = $('radioSearchTag').value;
  if (!name && !country && !tag) {
    msg.textContent = 'Escribí un nombre, un país o elegí un género para buscar.';
    return;
  }
  const q = new URLSearchParams({ limit: '24' });
  if (name) q.set('name', name);
  if (country) q.set('country', country);
  if (tag) q.set('tag', tag);
  msg.textContent = '';
  try {
    const data = await api('/radio/stations?' + q.toString());
    radioStations.search = data.stations || [];
    if (!radioStations.search.length) msg.textContent = 'No encontramos estaciones con esa búsqueda.';
  } catch {
    radioStations.search = [];
    msg.textContent = 'No se pudieron buscar estaciones. Revisá tu conexión e intentá de nuevo.';
  }
  renderRadio();
});
$('radioClearSearchBtn').addEventListener('click', () => {
  radioStations.search = null;
  $('radioMsg').textContent = '';
  renderRadio();
});
async function playRadioStation(st) {
  if (isGuestMode()) {
    const msg = $('partyMsg');
    if (msg) msg.textContent = 'Los invitados no reproducen audio en su dispositivo: la música suena en el equipo del anfitrión. Pedí canciones con "Agregar a la cola".';
    return;
  }
  liveStation = st;
  radioGenre = st.name; // mantiene el badge EN VIVO y el logro de radio
  currentId = null;
  currentTrack = {
    id: 'radio:' + st.id, title: st.name, artist: stationSub(st),
    album: '', duration: null, format: null, live: true,
  };
  queue = [];
  queuePos = -1;
  try { localStorage.setItem(LS.radio, '1'); } catch { /* sin almacenamiento */ }
  const msg = $('radioMsg');
  if (msg) msg.textContent = '';
  audio.src = st.url;
  try {
    await audio.play();
  } catch {
    if (msg) msg.textContent = 'No se pudo reproducir esta estación. Probá con otra.';
  }
  updatePlayerUI();
  if (currentView === 'radio') renderRadio();
}

/* ---------- Amigos (demo) ---------- */
function renderFriends() {
  $('friendsList').innerHTML = FRIENDS.map((f) => {
    const t = tracks[hashStr(f.name) % Math.max(tracks.length, 1)];
    return '<li><span class="avatar" aria-hidden="true">' + esc(f.name.charAt(0)) + '</span>' +
      '<span><strong>' + esc(f.name) + '</strong><br><span class="muted">' + esc(f.note) +
      (t ? ' · ahora: ' + esc(t.title) : '') + '</span></span></li>';
  }).join('');
  $('collabMembers').textContent = 'Integrantes: ' + COLLAB_MEMBERS.join(', ') + ' (de ejemplo)';
  if (collabIds === null) {
    collabIds = seededShuffle(tracks, hashStr('viernes')).slice(0, 8).map((t) => String(t.id));
    lsWrite(LS.collab, collabIds);
  }
  const list = collabIds.map(trackById).filter(Boolean);
  $('collabList').innerHTML = list.map((t) => trackRowHTML(t)).join('') ||
    '<p class="muted">La playlist colaborativa todavía no tiene canciones.</p>';
}

/* ---------- Wrapped ---------- */
function countTop(items, field) {
  const counts = {};
  items.forEach((it) => {
    const v = (it[field] || '').trim();
    if (v) counts[v] = (counts[v] || 0) + 1;
  });
  const sorted = Object.keys(counts).map((k) => ({ name: k, n: counts[k] })).sort((a, b) => b.n - a.n);
  return sorted;
}
function currentStreak() {
  const days = new Set(history.map((h) => (h.playedAt || '').slice(0, 10)));
  if (!days.size) return 0;
  let streak = 0;
  const d = new Date();
  if (!days.has(todayKey())) d.setDate(d.getDate() - 1);
  while (days.has(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}
function minutesInHistory(list) {
  return Math.round(list.reduce((acc, h) => acc + (Number(h.duration) || 0), 0) / 60);
}
function renderWrapped() {
  const totalMin = minutesInHistory(history);
  const topArtist = countTop(history, 'artist')[0];
  const topSong = countTop(history, 'title')[0];
  const topGenre = countTop(history, 'genre')[0];
  const streak = currentStreak();
  $('wrappedStats').innerHTML =
    statHTML(totalMin, 'minutos escuchados') +
    statHTML(topArtist ? topArtist.name : '—', 'artista top') +
    statHTML(topSong ? topSong.name : '—', 'canción top') +
    statHTML(topGenre ? topGenre.name : '—', 'género top') +
    statHTML(streak + (streak === 1 ? ' día' : ' días'), 'racha actual') +
    statHTML(history.length, 'reproducciones');
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: d.toLocaleDateString('es-ES', { month: 'short' }) });
  }
  const perMonth = months.map((m) => ({
    label: m.label,
    min: minutesInHistory(history.filter((h) => (h.playedAt || '').slice(0, 7) === m.key)),
  }));
  const max = Math.max.apply(null, perMonth.map((m) => m.min).concat([1]));
  $('monthlyChart').innerHTML = perMonth.map((m) =>
    '<div class="bar-col"><span class="bar-val">' + m.min + '</span>' +
    '<div class="bar" style="height:' + Math.max(3, Math.round((m.min / max) * 100)) + '%"></div>' +
    '<span class="bar-lbl">' + esc(m.label) + '</span></div>').join('');
  const topArtists = countTop(history, 'artist').slice(0, 5);
  const topSongs = countTop(history, 'title').slice(0, 5);
  $('wrappedTops').innerHTML = '<h3>Top artistas</h3><ul class="track-list">' +
    topArtists.map((a) => '<li><span class="meta"><span class="t">' + esc(a.name) + '</span><br><span class="s">' + a.n + ' reproducciones</span></span></li>').join('') + '</ul>' +
    '<h3>Top canciones</h3><ul class="track-list">' +
    topSongs.map((a) => '<li><span class="meta"><span class="t">' + esc(a.name) + '</span><br><span class="s">' + a.n + ' reproducciones</span></span></li>').join('') + '</ul>';
}
function statHTML(num, label) {
  return '<div class="stat"><div class="num">' + esc(String(num)) + '</div><div class="lbl">' + esc(label) + '</div></div>';
}

/* ---------- Perfil ---------- */
function renderProfile() {
  const now = new Date();
  const monthKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const monthMin = minutesInHistory(history.filter((h) => (h.playedAt || '').slice(0, 7) === monthKey));
  const streak = currentStreak();
  const topArtist = countTop(history, 'artist')[0];
  const distinctArtists = new Set(history.map((h) => h.artist).filter(Boolean)).size;
  const distinctGenres = new Set(history.map((h) => h.genre).filter(Boolean)).size;
  const totalMin = minutesInHistory(history);
  const radioPlayed = lsRead(LS.radio, null) === '1';
  const ach = [
    { name: 'Primera canción', done: history.length >= 1 },
    { name: '10 canciones escuchadas', done: history.length >= 10 },
    { name: '50 canciones escuchadas', done: history.length >= 50 },
    { name: '1 hora de música', done: totalMin >= 60 },
    { name: '5 horas de música', done: totalMin >= 300 },
    { name: '5 artistas distintos', done: distinctArtists >= 5 },
    { name: '3 géneros distintos', done: distinctGenres >= 3 },
    { name: 'Racha de 3 días', done: streak >= 3 },
    { name: 'Probaste la radio en vivo', done: radioPlayed },
  ];
  $('profileBox').innerHTML = me
    ? '<p><strong>Usuario:</strong> ' + esc(me.username) + '</p>' +
      '<p><strong>Rol:</strong> ' + esc(me.role || 'usuario') + '</p>' +
      '<p><strong>La cuenta vence:</strong> ' + esc(me.expires_at ? fmtDate(me.expires_at) : 'sin vencimiento registrado') + '</p>' +
      '<p><strong>Minutos este mes:</strong> ' + monthMin + '</p>' +
      '<p><strong>Racha:</strong> ' + streak + (streak === 1 ? ' día' : ' días') + '</p>' +
      '<p><strong>Artista top:</strong> ' + esc(topArtist ? topArtist.name : '—') + '</p>'
    : '<p class="muted">No se pudieron cargar los datos del perfil.</p>';
  $('achievements').innerHTML = ach.map((a) =>
    '<li class="' + (a.done ? 'done' : 'locked') + '">' + esc(a.name) + ' — ' + (a.done ? 'Logrado' : 'Pendiente') + '</li>').join('');
  const isAdmin = me && me.role === 'admin';
  $('adminBtn').classList.toggle('hidden', !isAdmin);
  $('adminBtnProfile').classList.toggle('hidden', !isAdmin);
}

/* ---------- Reproducción ---------- */
function setPlayIcons() {
  const playing = !audio.paused && !audio.ended && audio.src;
  const html = playing ? icon('pause') : icon('play');
  const barBtn = $('barPlayPause');
  const fullBtn = $('fullPlayPause');
  if (barBtn) barBtn.innerHTML = html;
  if (fullBtn) fullBtn.innerHTML = html;
  $('barEq').classList.toggle('on', !!playing);
  $('fullEq').classList.toggle('on', !!playing);
}
function updatePlayerUI() {
  const t = currentTrack;
  // Sin canción no hay nada que mostrar: la barra se oculta por completo
  // y el contenido deja de reservar su espacio (clase no-track en #app).
  $('playerBar').classList.toggle('hidden', !t);
  $('app').classList.toggle('no-track', !t);
  $('barTitle').textContent = t ? t.title : 'Sin canción';
  $('barArtist').innerHTML = t
    ? (t.artist
      ? '<span class="artist-link" data-artist="' + esc(t.artist) + '">' + esc(t.artist) + '</span>'
      : 'Artista desconocido')
    : 'Elegí una canción para escuchar';
  $('barCover').outerHTML = t
    ? coverHTML(t, 'small').replace('class="cover small"', 'id="barCover" class="cover small"')
    : '<span id="barCover" class="cover small">?</span>';
  const fmtBadge = $('barFormat');
  if (t && t.format) { fmtBadge.textContent = String(t.format).toUpperCase(); fmtBadge.classList.remove('hidden'); }
  else fmtBadge.classList.add('hidden');
  // En vivo no hay seek: el stream no tiene duración ni posición.
  $('barSeek').disabled = !!(t && t.live);
  $('fullSeek').disabled = !!(t && t.live);
  $('liveBadge').classList.toggle('hidden', !radioGenre);
  $('barShuffle').classList.toggle('active-toggle', shuffle);
  $('fullShuffle').classList.toggle('active-toggle', shuffle);
  $('barRepeat').classList.toggle('active-toggle', repeatMode > 0);
  $('fullRepeat').classList.toggle('active-toggle', repeatMode > 0);
  $('barRepeat').title = repeatMode === 2 ? 'Repetir una' : repeatMode === 1 ? 'Repetir todo' : 'Repetir';
  setPlayIcons();
  updateFavButtons();
  renderFullPlayer();
  renderQueue();
  updateDownloadUI();
}
function renderFullPlayer() {
  const t = currentTrack;
  $('fullCover').outerHTML = t
    ? coverHTML(t, 'big').replace('class="cover big"', 'id="fullCover" class="cover big"')
    : '<div id="fullCover" class="cover big">?</div>';
  $('fullTitle').textContent = t ? t.title : 'Sin canción';
  $('fullArtist').innerHTML = t
    ? ((t.artist
      ? '<span class="artist-link" data-artist="' + esc(t.artist) + '">' + esc(t.artist) + '</span>'
      : 'Artista desconocido') + (t.album ? ' · ' + esc(t.album) : ''))
    : '';
  const fb = $('fullFormat');
  if (t && t.format) { fb.textContent = String(t.format).toUpperCase(); fb.classList.remove('hidden'); }
  else fb.classList.add('hidden');
  $('fullDuration').textContent = t ? (t.live ? 'EN VIVO' : fmt(t.duration)) : '';
  // Letra y botón de karaoke: sin canción no hay a dónde ir a cantar.
  $('playerKaraokeBtn').classList.toggle('hidden', !t);
  renderPlayerLyrics();
}
function renderQueue() {
  const ul = $('queueList');
  if (!ul) return;
  if (!queue.length) { ul.innerHTML = '<p class="muted">La cola está vacía.</p>'; return; }
  ul.innerHTML = queue.map((id, i) => {
    const t = trackById(id);
    if (!t) return '';
    return '<li data-id="' + esc(String(t.id)) + '" class="' + (i === queuePos ? 'playing' : '') + '">' +
      coverHTML(t, 'thumb') +
      '<span class="meta"><span class="t">' + esc(t.title) + '</span><br><span class="s">' +
      esc(t.artist || 'Artista desconocido') + '</span></span>' +
      '<span class="d">' + esc(fmt(t.duration)) + '</span></li>';
  }).join('');
}
async function cachedObjectUrl(id) {
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    const res = await cache.match('/api/stream/' + id);
    if (!res) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (blobUrls[id]) URL.revokeObjectURL(blobUrls[id]);
    blobUrls[id] = url;
    return url;
  } catch { return null; }
}
async function playTrack(id, opts) {
  const o = opts || {};
  // Los invitados no reproducen audio en su dispositivo: la música suena
  // en el equipo del anfitrión. Solo pueden pedir canciones para la cola.
  if (isGuestMode()) {
    const msg = $('partyMsg');
    if (msg) msg.textContent = 'Los invitados no reproducen audio en su dispositivo: la música suena en el equipo del anfitrión. Pedí canciones con "Agregar a la cola".';
    return;
  }
  const t = trackById(id);
  if (!t) return;
  if (o.queueIds) { queue = o.queueIds.map(String); }
  if (!queue.length || queue.indexOf(String(id)) === -1) {
    queue = tracks.map((x) => String(x.id));
  }
  queuePos = queue.indexOf(String(id));
  // Al reproducir una canción de la biblioteca se sale del modo radio en vivo.
  liveStation = null;
  radioGenre = null;
  currentId = t.id;
  currentTrack = t;
  const offlineUrl = await cachedObjectUrl(t.id);
  audio.src = offlineUrl || ('/api/stream/' + encodeURIComponent(String(t.id)));
  audio.play().catch(() => {});
  pushHistory(t);
  updatePlayerUI();
  if (currentView === 'inicio') renderHome();
  if (currentView === 'buscar') renderSearch();
  if (currentView === 'favoritos') renderFavsHistory();
  if (currentView === 'descubrir') renderDiscover();
  if (currentView === 'radio') renderRadio();
  loadLyrics(t);
}
function nextTrack(auto) {
  if (!queue.length) return;
  if (auto && repeatMode === 2) { audio.currentTime = 0; audio.play().catch(() => {}); return; }
  let nextPos;
  if (shuffle && queue.length > 1) {
    do { nextPos = Math.floor(Math.random() * queue.length); } while (nextPos === queuePos);
  } else {
    nextPos = queuePos + 1;
  }
  if (nextPos >= queue.length) {
    if (repeatMode === 1) nextPos = 0;
    else return;
  }
  playTrack(queue[nextPos]);
}
function prevTrack() {
  if (liveStation) { audio.play().catch(() => {}); return; } // en vivo no hay anterior
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  if (!queue.length) return;
  const prevPos = queuePos <= 0 ? (repeatMode === 1 ? queue.length - 1 : 0) : queuePos - 1;
  playTrack(queue[prevPos]);
}
function togglePlay() {
  if (!audio.src && queue.length) { playTrack(queue[0], {}); return; }
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}
function cycleRepeat() {
  repeatMode = (repeatMode + 1) % 3;
  updatePlayerUI();
}

/* ---------- Descarga offline (Cache Storage) ---------- */
async function isDownloaded(id) {
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    return !!(await cache.match('/api/stream/' + id));
  } catch { return false; }
}
async function updateDownloadUI() {
  const label = $('fullDownloadLabel');
  const barBtn = $('barDownload');
  const note = $('offlineNote');
  if (isGuestMode()) {
    if (label) label.textContent = 'Descargar (no disponible para invitados)';
    if (barBtn) barBtn.disabled = true;
    if (note) note.textContent = 'Los invitados no pueden descargar canciones.';
    return;
  }
  if (!('caches' in window)) {
    if (label) label.textContent = 'Descargar (no disponible)';
    if (barBtn) barBtn.disabled = true;
    if (note) note.textContent = 'La descarga offline no está disponible en este navegador (sin Cache Storage).';
    return;
  }
  if (barBtn) barBtn.disabled = !currentTrack;
  if (!currentTrack) {
    if (label) label.textContent = 'Descargar';
    if (note) note.textContent = '';
    return;
  }
  if (currentTrack.live) {
    if (label) label.textContent = 'Descargar (no disponible en radio en vivo)';
    if (barBtn) barBtn.disabled = true;
    if (note) note.textContent = 'La radio en vivo no se puede descargar: es un stream en directo.';
    return;
  }
  const done = await isDownloaded(currentTrack.id);
  if (label) label.textContent = done ? 'Descargado' : 'Descargar';
  if (barBtn) barBtn.classList.toggle('faved', done);
  if (note) note.textContent = done
    ? 'Guardada sin conexión: al reproducir se usa la copia descargada.'
    : 'Descarga el archivo original (sin transcodificar) para escucharlo sin conexión.';
}
async function toggleDownload() {
  const t = currentTrack;
  if (!t || t.live || !('caches' in window)) return; // la radio en vivo no se descarga
  const label = $('fullDownloadLabel');
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    const key = '/api/stream/' + t.id;
    if (await cache.match(key)) {
      await cache.delete(key);
      if (blobUrls[t.id]) { URL.revokeObjectURL(blobUrls[t.id]); delete blobUrls[t.id]; }
    } else {
      if (label) label.textContent = 'Descargando…';
      const res = await fetch(key);
      if (!res.ok) throw new Error('descarga fallida');
      await cache.put(new Request(key), res);
    }
  } catch {
    if (label) label.textContent = 'Error al descargar';
    setTimeout(updateDownloadUI, 2000);
    return;
  }
  updateDownloadUI();
}

/* ---------- Temporizador para dormir (solo en memoria) ---------- */
function clearSleep() {
  if (sleepTimerId) { clearTimeout(sleepTimerId); sleepTimerId = null; }
  if (sleepIntervalId) { clearInterval(sleepIntervalId); sleepIntervalId = null; }
  sleepUntil = null;
  $('sleepStatus').textContent = '';
}
function setSleep(minutes) {
  clearSleep();
  if (!minutes) return;
  sleepUntil = Date.now() + minutes * 60000;
  $('sleepStatus').textContent = 'La música se pausará en ' + minutes + ' min.';
  sleepTimerId = setTimeout(() => {
    audio.pause();
    clearSleep();
    $('sleepStatus').textContent = 'Temporizador cumplido: reproducción en pausa.';
    $('sleepSelect').value = '0';
  }, minutes * 60000);
  sleepIntervalId = setInterval(() => {
    if (!sleepUntil) return;
    const left = Math.max(0, sleepUntil - Date.now());
    const m = Math.floor(left / 60000);
    const s = Math.floor((left % 60000) / 1000).toString().padStart(2, '0');
    $('sleepStatus').textContent = 'La música se pausará en ' + m + ':' + s + '.';
  }, 1000);
}

/* ---------- Eventos del reproductor ---------- */
$('barPlayPause').addEventListener('click', togglePlay);
$('fullPlayPause').addEventListener('click', togglePlay);
$('barNext').addEventListener('click', () => nextTrack(false));
$('fullNext').addEventListener('click', () => nextTrack(false));
$('barPrev').addEventListener('click', prevTrack);
$('fullPrev').addEventListener('click', prevTrack);
$('barShuffle').addEventListener('click', () => { shuffle = !shuffle; updatePlayerUI(); });
$('fullShuffle').addEventListener('click', () => { shuffle = !shuffle; updatePlayerUI(); });
$('barRepeat').addEventListener('click', cycleRepeat);
$('fullRepeat').addEventListener('click', cycleRepeat);
$('barFav').addEventListener('click', () => { if (currentId != null) toggleFav(currentId); });
$('fullFav').addEventListener('click', () => { if (currentId != null) toggleFav(currentId); });
$('barDownload').addEventListener('click', toggleDownload);
$('fullDownload').addEventListener('click', toggleDownload);
$('barNow').addEventListener('click', () => showView('reproductor'));
$('volume').addEventListener('input', (e) => { audio.volume = Number(e.target.value) / 100; });
$('sleepSelect').addEventListener('change', (e) => setSleep(Number(e.target.value)));
function bindSeek(input, mirror) {
  input.addEventListener('input', () => {
    if (audio.duration) audio.currentTime = (Number(input.value) / 100) * audio.duration;
  });
}
bindSeek($('barSeek'));
bindSeek($('fullSeek'));
$('queueList').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) playTrack(li.dataset.id);
});

/* ---------- Reproductor: letra y karaoke ---------- */
// Tocar una línea con tiempo salta a ese momento de la canción (como
// en Spotify); las letras planas no tienen tiempo y no se pueden tocar.
$('playerLyricsBox').addEventListener('click', (e) => {
  const line = e.target && e.target.closest ? e.target.closest('.line[data-t]') : null;
  if (!line || !currentTrack) return;
  const t = parseFloat(line.dataset.t);
  if (Number.isNaN(t)) return;
  audio.currentTime = t;
  audio.play().catch(() => {});
});
// Pasar a karaoke con la canción actual: la vista Karaoke usa el mismo
// lyricsState, así que muestra la misma letra sin volver a cargarla.
$('playerKaraokeBtn').addEventListener('click', () => {
  if (currentTrack) showView('karaoke');
});

audio.addEventListener('play', setPlayIcons);
audio.addEventListener('pause', setPlayIcons);
audio.addEventListener('ended', () => nextTrack(true));
// Si se cae el stream en vivo, avisar y dejar probar otra estación.
audio.addEventListener('error', () => {
  if (!liveStation) return;
  const msg = $('radioMsg');
  if (msg) msg.textContent = 'No se pudo reproducir esta estación (se cayó el stream). Probá con otra.';
  setPlayIcons();
});
audio.addEventListener('loadedmetadata', () => {
  if (liveStation) {
    $('barDur').textContent = 'EN VIVO';
    $('fullDur').textContent = 'EN VIVO';
    return;
  }
  $('barDur').textContent = fmt(audio.duration);
  $('fullDur').textContent = fmt(audio.duration);
});
audio.addEventListener('timeupdate', () => {
  if (liveStation) {
    $('barCur').textContent = 'EN VIVO';
    $('fullCur').textContent = 'EN VIVO';
    return;
  }
  const pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  $('barSeek').value = pct;
  $('fullSeek').value = pct;
  $('barCur').textContent = fmt(audio.currentTime);
  $('fullCur').textContent = fmt(audio.currentTime);
  updateLyricsHighlight();
});

/* ---------- Búsqueda: eventos ---------- */
$('searchInput').addEventListener('input', renderSearch);
$('requestDownloadBtn').addEventListener('click', requestDownload);
$('homeSearch').addEventListener('input', () => {
  $('searchInput').value = $('homeSearch').value;
  showView('buscar');
});
document.querySelectorAll('#filterChips .chip').forEach((c) => {
  c.addEventListener('click', () => {
    searchFilter = c.dataset.filter;
    document.querySelectorAll('#filterChips .chip').forEach((x) => x.classList.toggle('active', x === c));
    renderSearch();
  });
});

/* ---------- Página de artista: eventos ---------- */
$('artistBackBtn').addEventListener('click', () => goBack());
$('artistPlayAllBtn').addEventListener('click', () => {
  const list = artistTracks(currentArtist);
  if (list.length) playTrack(list[0].id, { queueIds: list.map((t) => String(t.id)) });
});
$('artistReleaseBackBtn').addEventListener('click', () => {
  openRelease = null;
  renderArtist();
});
$('artistReleasePlayBtn').addEventListener('click', () => {
  if (openRelease && openRelease.tracks.length) {
    playTrack(openRelease.tracks[0].id, { queueIds: openRelease.tracks.map((t) => String(t.id)) });
  }
});
$('artistReleasePartyBtn').addEventListener('click', () => addReleaseToParty(openRelease));
bindTrackList($('artistReleaseTracks'), (id) => {
  if (openRelease) playFromList(id, openRelease.tracks);
});

/* ---------- Playlists: eventos ---------- */
$('playlistForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (isGuestMode()) return; // los invitados no crean playlists
  const name = $('playlistName').value.trim();
  if (!name) return;
  playlists.push({ id: 'pl-' + Date.now(), name, createdAt: new Date().toISOString(), trackIds: [] });
  savePlaylists();
  $('playlistName').value = '';
  renderPlaylists();
});
$('backPlaylists').addEventListener('click', () => { openPlaylistId = null; renderPlaylists(); });
$('playPlaylistBtn').addEventListener('click', () => {
  const p = playlists.find((x) => x.id === openPlaylistId);
  if (p && p.trackIds.length) playTrack(p.trackIds[0], { queueIds: p.trackIds });
});
$('shufflePlaylistBtn').addEventListener('click', () => {
  const p = playlists.find((x) => x.id === openPlaylistId);
  if (p && p.trackIds.length) {
    const shuffled = seededShuffle(p.trackIds, Date.now() % 2147483647);
    playTrack(shuffled[0], { queueIds: shuffled });
  }
});
$('deletePlaylistBtn').addEventListener('click', () => {
  const p = playlists.find((x) => x.id === openPlaylistId);
  if (!p) return;
  if (window.confirm('¿Eliminar la playlist "' + p.name + '"?')) {
    playlists = playlists.filter((x) => x.id !== openPlaylistId);
    savePlaylists();
    openPlaylistId = null;
    renderPlaylists();
  }
});
$('addTrackBtn').addEventListener('click', () => {
  const p = playlists.find((x) => x.id === openPlaylistId);
  const sel = $('addTrackSelect');
  if (!p || !sel.value) return;
  p.trackIds.push(sel.value);
  savePlaylists();
  openPlaylist(openPlaylistId);
});
bindTrackList($('playlistTracks'), (id) => {
  const p = playlists.find((x) => x.id === openPlaylistId);
  playFromList(id, p ? p.trackIds.map(trackById).filter(Boolean) : tracks);
});
bindTrackList($('searchResults'), (id) => playFromList(id, tracks));
bindTrackList($('favList'), (id) => playFromList(id, tracks));
bindTrackList($('historyList'), (id) => playFromList(id, tracks));
bindTrackList($('flowList'), (id) => playFromList(id, flowTracks()));
bindTrackList($('becauseList'), (id) => playFromList(id, tracks));
bindTrackList($('collabList'), (id) => {
  const list = (collabIds || []).map(trackById).filter(Boolean);
  playFromList(id, list);
});
$('clearHistoryBtn').addEventListener('click', () => {
  history = [];
  lsWrite(LS.history, history);
  renderFavsHistory();
});

/* ---------- Descubrir: Flow ---------- */
$('playFlowBtn').addEventListener('click', () => {
  const flow = flowTracks();
  if (flow.length) playTrack(flow[0].id, { queueIds: flow.map((t) => String(t.id)) });
});

/* ---------- Karaoke: eventos ---------- */
$('duoToggle').addEventListener('change', renderLyrics);
$('duoPartner').addEventListener('change', renderLyrics);

/* ---------- Login / logout / arranque ---------- */
function showLogin() {
  stopDownloadPoll();
  backTrapInstalled = false;
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
}
function openAdmin() {
  window.open('http://' + window.location.hostname + ':8081/admin/', '_blank');
}
$('adminBtn').addEventListener('click', openAdmin);
$('adminBtnProfile').addEventListener('click', openAdmin);
async function showApp() {
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  installBackTrap();
  applyGuestMode();
  tracks = await api('/tracks');
  if (isGuestMode()) {
    // Invitado: sin perfil, sin playlists ni favoritos. Directo a la fiesta.
    updatePlayerUI();
    showView('karaoke');
    return;
  }
  // El polling de descargas solo corre con sesión de usuario (los
  // invitados no descargan y el endpoint pide login).
  startDownloadPoll();
  if (collabIds === null) {
    collabIds = seededShuffle(tracks, hashStr('viernes')).slice(0, 8).map((t) => String(t.id));
    lsWrite(LS.collab, collabIds);
  }
  renderHome();
  updatePlayerUI();
  renderProfile();
}
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('loginMsg');
  msg.textContent = '';
  $('loginBtn').disabled = true;
  try {
    me = await api('/login', {
      method: 'POST',
      body: JSON.stringify({ username: $('user').value.trim(), password: $('pass').value }),
    });
    $('pass').value = '';
    // Al entrar con usuario se descarta cualquier sesión de invitado previa.
    guest = null;
    lsWrite(LS.guest, null);
    await showApp();
  } catch (err) {
    if (err.status === 401) msg.textContent = 'Usuario o contraseña incorrectos.';
    else if (err.status === 403) msg.textContent = 'Tu cuenta ha vencido. Contacta al administrador.';
    else if (err.status === 429) msg.textContent = 'Demasiados intentos. Esperá 15 minutos e intentá de nuevo.';
    else msg.textContent = 'No se pudo iniciar sesión. Revisá tu conexión e intentá de nuevo.';
  } finally {
    $('loginBtn').disabled = false;
  }
});
$('logoutBtn').addEventListener('click', async () => {
  if (isGuestMode()) { exitGuest(); return; }
  stopPartyPolling();
  party = null;
  partyCurrentTrackId = null;
  audio.pause();
  audio.removeAttribute('src');
  clearSleep();
  currentId = null;
  currentTrack = null;
  queue = [];
  queuePos = -1;
  radioGenre = null;
  liveStation = null;
  await api('/logout', { method: 'POST' }).catch(() => {});
  showLogin();
});
$('guestExitBtn').addEventListener('click', () => exitGuest());

/* ---------- Login como invitado ---------- */
$('showGuestLogin').addEventListener('click', () => {
  $('loginForm').classList.add('hidden');
  $('showGuestLogin').classList.add('hidden');
  $('guestLoginBox').classList.remove('hidden');
});
$('showLoginForm').addEventListener('click', () => {
  $('guestLoginBox').classList.add('hidden');
  $('loginForm').classList.remove('hidden');
  $('showGuestLogin').classList.remove('hidden');
});
$('guestLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('guestLoginMsg');
  msg.textContent = '';
  $('guestLoginBtn').disabled = true;
  try {
    await enterAsGuest($('guestLoginCode').value.trim(), $('guestLoginNickname').value.trim());
  } catch (err) {
    if (err.status === 404) msg.textContent = 'No existe una sala con ese código.';
    else if (err.status === 410) msg.textContent = 'Esa sala ya se cerró.';
    else if (err.status === 400) msg.textContent = err.message || 'Revisá el código y el apodo.';
    else msg.textContent = 'No se pudo entrar a la fiesta. Revisá tu conexión e intentá de nuevo.';
  } finally {
    $('guestLoginBtn').disabled = false;
  }
});

(async () => {
  fillIcons(document);
  audio.volume = 0.8;
  // Link compartido de una fiesta (?room=ABC123): prellena los códigos.
  const roomParam = new URLSearchParams(window.location.search).get('room');
  if (roomParam) {
    ['joinCode', 'guestCode', 'guestLoginCode'].forEach((id) => {
      const el = $(id);
      if (el) el.value = roomParam.toUpperCase();
    });
  }
  try {
    me = await api('/me');
    await showApp();
    // Al entrar, la vista actual es la entrada inicial; si la URL trae
    // #/vista (recarga o link), se restaura esa vista. Ojo: la vista de
    // la URL se lee ANTES de mostrarla, porque showView reescribe el hash.
    const hashView = (window.location.hash || '').replace(/^#\/?/, '');
    const targetView = VIEWS.indexOf(hashView) !== -1 ? hashView : currentView;
    navStack = [targetView];
    if (targetView !== currentView) showView(targetView, { push: false });
  } catch {
    // Sin sesión de usuario: ¿hay una sesión de invitado guardada?
    if (guest && guest.guestToken && guest.roomCode) {
      try {
        const room = await api('/rooms/' + encodeURIComponent(guest.roomCode));
        await showApp();
        joinPartyState(room);
      } catch {
        guest = null;
        lsWrite(LS.guest, null);
        showLogin();
      }
    } else {
      showLogin();
    }
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
})();

/* Exportable para tests en Node (en el navegador `module` no existe). */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { classifyRelease, groupReleases };
}
