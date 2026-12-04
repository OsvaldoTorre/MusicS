// Utilidades puras, portadas de web/app.js (mismo comportamiento).

export const fmt = (s: number | null | undefined): string => {
  if (s == null || Number.isNaN(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60)
    .toString()
    .padStart(2, '0');
  return `${m}:${sec}`;
};

export function hashStr(s: string): number {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const out = arr.slice();
  const rnd = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export const todayKey = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
};

const GRADIENTS: Array<[string, string]> = [
  ['#A238FF', '#EF5466'],
  ['#FF7A59', '#EF5466'],
  ['#A238FF', '#5B2EE5'],
  ['#EF5466', '#FF7A59'],
  ['#2E9BFF', '#A238FF'],
  ['#00C6A2', '#2E9BFF'],
  ['#FFB03A', '#EF5466'],
  ['#7C5CFF', '#00C6A2'],
];

export function gradientFor(key: string): string {
  const g = GRADIENTS[hashStr(key) % GRADIENTS.length];
  return `linear-gradient(135deg,${g[0]},${g[1]})`;
}

/* ---------- Clasificación de lanzamientos (igual que web/app.js) ----------
   Regla: 1-2 canciones = Sencillo; 3-6 = EP; 7 o más con 30 min o más =
   Álbum. 7 o más con menos de 30 min es EP (manda la duración). */
export function classifyRelease(trackCount: number, totalSeconds: number): string {
  const n = Math.max(0, Math.floor(Number(trackCount) || 0));
  const secs = Math.max(0, Number(totalSeconds) || 0);
  if (n <= 2) return 'Sencillo';
  if (n >= 7 && secs >= 1800) return 'Álbum';
  return 'EP';
}

export interface ReleaseTrack {
  id: number | string;
  title: string;
  artist?: string;
  album?: string;
  duration?: number | null;
}

export interface Release {
  name: string;
  type: string;
  tracks: ReleaseTrack[];
  trackCount: number;
  totalSeconds: number;
  coverTrack: ReleaseTrack;
}

export function groupReleases(artistTracks: ReleaseTrack[]): Release[] {
  const byAlbum = new Map<string, { name: string; tracks: ReleaseTrack[] }>();
  const singles: ReleaseTrack[] = [];
  (artistTracks || []).forEach((t) => {
    const album = (t.album || '').trim();
    if (!album) {
      singles.push(t);
      return;
    }
    const key = album.toLowerCase();
    if (!byAlbum.has(key)) byAlbum.set(key, { name: album, tracks: [] });
    byAlbum.get(key)!.tracks.push(t);
  });
  const releases = [...byAlbum.values()].map((g) => toRelease(g.name, g.tracks));
  singles.forEach((t) => releases.push(toRelease(t.title, [t])));
  releases.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return releases;
}

function toRelease(name: string, releaseTracks: ReleaseTrack[]): Release {
  const totalSeconds = releaseTracks.reduce((acc, t) => acc + (Number(t.duration) || 0), 0);
  return {
    name,
    type: classifyRelease(releaseTracks.length, totalSeconds),
    tracks: releaseTracks,
    trackCount: releaseTracks.length,
    totalSeconds,
    coverTrack: releaseTracks[0],
  };
}
