const $ = (id) => document.getElementById(id);
const audio = $('audio');

let tracks = [];      // todas las canciones
let view = [];        // canciones que coinciden con la búsqueda
let currentId = null; // id de la canción que suena

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmt = (s) => {
  if (!s || isNaN(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return `${m}:${sec}`;
};

async function api(path, opts = {}) {
  const r = await fetch('/api' + path, {
    ...opts,
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.status);
  return data;
}

function showLogin() {
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
}

async function showApp() {
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  tracks = await api('/tracks');
  filtrar();
}

function filtrar() {
  const q = $('search').value.trim().toLowerCase();
  view = tracks.filter((t) =>
    [t.title, t.artist, t.album].some((v) => (v || '').toLowerCase().includes(q))
  );
  $('list').innerHTML = view.map((t) => `
    <li data-id="${t.id}" class="${t.id === currentId ? 'playing' : ''}">
      <div class="t">${esc(t.title)}</div>
      <div class="s">${esc(t.artist || 'Artista desconocido')}${t.album ? ' · ' + esc(t.album) : ''}</div>
      <div class="d">${fmt(t.duration)}</div>
    </li>`).join('');
  $('empty').classList.toggle('hidden', view.length > 0);
}

function play(id) {
  const t = tracks.find((x) => x.id === id);
  if (!t) return;
  currentId = id;
  audio.src = `/api/stream/${id}`;
  audio.play().catch(() => {});
  $('player').classList.remove('hidden');
  $('nowTitle').textContent = t.title;
  $('nowArtist').textContent = t.artist || '';
  $('dur').textContent = fmt(t.duration);
  filtrar();
}

function paso(delta) {
  if (!view.length) return;
  const i = view.findIndex((t) => t.id === currentId);
  const next = view[(i + delta + view.length) % view.length];
  play(next.id);
}

// Lista: clic para reproducir
$('list').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (li) play(Number(li.dataset.id));
});

$('search').addEventListener('input', filtrar);

// Controles
$('playPause').onclick = () => {
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
};
$('next').onclick = () => paso(1);
$('prev').onclick = () => {
  // Si lleva más de 3 segundos, vuelve al inicio; si no, va a la anterior
  if (audio.currentTime > 3) audio.currentTime = 0;
  else paso(-1);
};

audio.addEventListener('play', () => { $('playPause').textContent = '⏸'; });
audio.addEventListener('pause', () => { $('playPause').textContent = '▶'; });
audio.addEventListener('ended', () => paso(1));

audio.addEventListener('loadedmetadata', () => {
  $('dur').textContent = fmt(audio.duration);
});

audio.addEventListener('timeupdate', () => {
  $('cur').textContent = fmt(audio.currentTime);
  if (audio.duration) $('seek').value = (audio.currentTime / audio.duration) * 100;
});

$('seek').addEventListener('input', (e) => {
  if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
});

// Login / logout
async function entrar() {
  $('loginMsg').textContent = '';
  try {
    await api('/login', {
      method: 'POST',
      body: JSON.stringify({ username: $('user').value, password: $('pass').value }),
    });
    $('pass').value = '';
    await showApp();
  } catch (e) {
    $('loginMsg').textContent = e.message === 'cuenta vencida'
      ? 'Tu cuenta ha vencido. Contacta al administrador.'
      : 'Usuario o contraseña incorrectos.';
  }
}

$('loginBtn').onclick = entrar;
$('pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });

$('logoutBtn').onclick = async () => {
  audio.pause();
  audio.removeAttribute('src');
  await api('/logout', { method: 'POST' }).catch(() => {});
  currentId = null;
  $('player').classList.add('hidden');
  showLogin();
};

// Arranque: si hay sesión válida, entra directo
(async () => {
  try {
    await api('/me');
    await showApp();
  } catch {
    showLogin();
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
})();
