// Cliente de la API del servidor Fastify actual (sin cambios en el
// servidor en este hito). Contrato verificado contra server/src/index.js
// y server/src/radio.js en la rama nueva-interfaz (head 91e187c).
//
// Sesión: cookie httpOnly que pone POST /api/login; fetch manda las
// cookies con credentials: 'same-origin'. Los invitados de karaoke
// mandan su token en el header X-Guest-Token (nunca como cookie).
//
// Correcciones al encargo original: el endpoint de letras es
// POST /api/admin/lyrics/fetch (no /lyrics/start), y la radio real es
// GET /api/radio/top y /api/radio/stations (proxy con caché a
// Radio Browser en el servidor; el audio va directo a la URL del stream).

export interface Track {
  id: number | string;
  title: string;
  artist?: string;
  album?: string;
  genre?: string;
  duration?: number | null;
  format?: string;
  live?: boolean;
}

export interface TrackDetail extends Track {
  lyrics?: string | null;
}

export interface User {
  id: number;
  username: string;
  role: 'admin' | 'user';
  expires_at?: number | null;
  created_at?: number;
}

export interface Station {
  id: string;
  name: string;
  url: string;
  favicon?: string;
  country?: string;
  countrycode?: string;
  tags?: string[];
  bitrate?: number;
  codec?: string;
  votes?: number;
}

export interface RoomMember {
  id: string;
  name: string;
  isHost?: boolean;
  guest?: boolean;
}

export interface RoomQueueItem {
  trackId: number | string;
  title: string;
  artist?: string;
  addedBy?: string;
}

export interface Room {
  code: string;
  name?: string;
  hostId?: number | string;
  hostName?: string;
  members: RoomMember[];
  queue: RoomQueueItem[];
  current?: RoomQueueItem | null;
  createdAt?: number;
}

export interface DownloadRequest {
  id: number;
  query: string;
  tool?: string;
  status: 'pending' | 'approved' | 'rejected' | 'done' | 'failed';
  username?: string;
  created_at?: number | string;
  error?: string | null;
}

export interface LyricsJobStatus {
  status: 'idle' | 'running' | 'done' | 'error';
  total: number;
  processed: number;
  found: number;
  notFound: number;
  errors: number;
  current?: string | null;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// El token de invitado vive en localStorage con la misma clave que el
// frontend vanilla ('musics.guest'), así ambos frontends interoperan.
export interface GuestSession {
  guestToken: string;
  roomCode: string;
  nickname: string;
  guestId: string;
}

const GUEST_KEY = 'musics.guest';

export function readGuest(): GuestSession | null {
  try {
    const v = JSON.parse(localStorage.getItem(GUEST_KEY) || 'null');
    return v && v.guestToken ? (v as GuestSession) : null;
  } catch {
    return null;
  }
}

export function writeGuest(g: GuestSession | null): void {
  try {
    if (g) localStorage.setItem(GUEST_KEY, JSON.stringify(g));
    else localStorage.removeItem(GUEST_KEY);
  } catch {
    /* sin almacenamiento */
  }
}

export function coverUrl(id: number | string, guest?: GuestSession | null): string {
  const qs =
    guest && guest.guestToken ? `?guestToken=${encodeURIComponent(guest.guestToken)}` : '';
  return `/api/cover/${encodeURIComponent(String(id))}${qs}`;
}

export function streamUrl(id: number | string): string {
  return `/api/stream/${encodeURIComponent(String(id))}`;
}

export async function api<T>(path: string, opts?: { method?: string; body?: unknown }): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  const guest = readGuest();
  if (guest?.guestToken) headers['X-Guest-Token'] = guest.guestToken;
  const res = await fetch(`/api${path}`, {
    method: opts?.method || 'GET',
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string; message?: string }).error ||
        (data as { message?: string }).message ||
        `Error ${res.status}`,
      res.status,
    );
  }
  return data as T;
}

// ---------- Auth ----------
export const login = (username: string, password: string) =>
  api<{ username: string; role: string }>('/login', {
    method: 'POST',
    body: { username, password },
  });

export const logout = () => api<{ ok: boolean }>('/logout', { method: 'POST' });

export const getMe = () => api<User>('/me');

// ---------- Biblioteca ----------
export const getTracks = () => api<Track[]>('/tracks');

export const getTrack = (id: number | string) =>
  api<TrackDetail>(`/tracks/${encodeURIComponent(String(id))}`);

// ---------- Radio en vivo (Radio Browser vía proxy del servidor) ----------
export const getRadioTop = (limit = 12) =>
  api<{ stations: Station[] }>(`/radio/top?limit=${limit}`);

export const getRadioStations = (params: {
  name?: string;
  country?: string;
  tag?: string;
  limit?: number;
}) => {
  const q = new URLSearchParams({ limit: String(params.limit ?? 24) });
  if (params.name) q.set('name', params.name);
  if (params.country) q.set('country', params.country);
  if (params.tag) q.set('tag', params.tag);
  return api<{ stations: Station[] }>(`/radio/stations?${q.toString()}`);
};

// ---------- Salas de karaoke ----------
export const createRoom = (name?: string) =>
  api<Room>('/rooms', { method: 'POST', body: { name: name || undefined } });

export const joinRoom = (code: string) =>
  api<Room>('/rooms/join', { method: 'POST', body: { code } });

export const guestJoinRoom = (code: string, nickname: string) =>
  api<GuestSession & { room: Room }>('/rooms/guest-join', {
    method: 'POST',
    body: { code, nickname },
  });

export const getRoom = (code: string) => api<Room>(`/rooms/${encodeURIComponent(code)}`);

export const addToRoomQueue = (code: string, trackId: number | string) =>
  api<{ ok: boolean; room: Room }>(`/rooms/${encodeURIComponent(code)}/queue`, {
    method: 'POST',
    body: { trackId },
  });

export const roomNext = (code: string) =>
  api<{ ok: boolean; room: Room }>(`/rooms/${encodeURIComponent(code)}/next`, {
    method: 'POST',
  });

export const roomKick = (code: string, memberId: string) =>
  api<Room>(`/rooms/${encodeURIComponent(code)}/kick`, {
    method: 'POST',
    body: { memberId },
  });

export const roomClose = (code: string) =>
  api<{ ok: boolean }>(`/rooms/${encodeURIComponent(code)}/close`, { method: 'POST' });

// ---------- Solicitudes de descarga ----------
export const createDownloadRequest = (query: string, tool?: string) =>
  api<DownloadRequest>('/download-requests', {
    method: 'POST',
    body: { query, tool: tool || 'yt-dlp' },
  });

export const listMyDownloadRequests = () => api<DownloadRequest[]>('/download-requests');

// ---------- Admin ----------
export const listAdminUsers = () => api<User[]>('/admin/users');

export const adminScan = () => api<{ tracks: number }>('/admin/scan', { method: 'POST' });

export const adminDownload = (url: string, tool?: string) =>
  api<{ ok: boolean }>('/admin/download', {
    method: 'POST',
    body: { url, tool },
  });

export const adminLyricsFetch = () =>
  api<LyricsJobStatus>('/admin/lyrics/fetch', { method: 'POST' });

export const adminLyricsStatus = () => api<LyricsJobStatus>('/admin/lyrics/status');

export const listAllDownloadRequests = () => api<DownloadRequest[]>('/admin/download-requests');

export const approveDownloadRequest = (id: number) =>
  api<DownloadRequest>(`/admin/download-requests/${id}/approve`, { method: 'POST' });

export const rejectDownloadRequest = (id: number) =>
  api<DownloadRequest>(`/admin/download-requests/${id}/reject`, { method: 'POST' });
