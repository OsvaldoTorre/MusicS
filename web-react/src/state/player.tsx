import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { getTrack, getTracks, streamUrl } from '../api/client';
import type { Station, Track } from '../api/client';
import { activeLineIndex, parseLyrics } from '../lib/lyrics';
import type { LyricLine } from '../lib/lyrics';
import { useAuth } from './auth';

// Historial y favoritos son locales (localStorage), igual que en el
// vanilla: mismas claves ('musics.history', 'musics.favs') para que
// ambos frontends compartan los datos.
const LS = { favs: 'musics.favs', history: 'musics.history', radio: 'musics.radioPlayed' };

function lsRead<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v == null ? fallback : (v as T);
  } catch {
    return fallback;
  }
}

function lsWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sin almacenamiento */
  }
}

export interface HistoryItem {
  id: number | string;
  title: string;
  artist?: string;
  album?: string;
  genre?: string;
  duration?: number | null;
  playedAt: string;
}

interface PlayerState {
  tracks: Track[];
  tracksLoading: boolean;
  tracksError: string | null;
  loadTracks: () => Promise<void>;
  current: Track | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: 0 | 1 | 2;
  queue: string[];
  queuePos: number;
  liveStation: Station | null;
  lyrics: LyricLine[];
  lyricsTimed: boolean;
  lyricsLoading: boolean;
  activeLyric: number;
  favs: string[];
  history: HistoryItem[];
  playTrack: (id: number | string, opts?: { queueIds?: string[] }) => void;
  playRadioStation: (station: Station) => void;
  toggle: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  seek: (t: number) => void;
  seekFraction: (f: number) => void;
  setVolume: (v: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleFav: (id: number | string) => void;
  isFav: (id: number | string) => boolean;
  clearHistory: () => void;
  stopRadio: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
}

const PlayerContext = createContext<PlayerState | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { isGuest } = useAuth();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [tracksLoading, setTracksLoading] = useState(false);
  const [tracksError, setTracksError] = useState<string | null>(null);
  const [current, setCurrent] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<0 | 1 | 2>(0);
  const [queue, setQueue] = useState<string[]>([]);
  const [queuePos, setQueuePos] = useState(-1);
  const [liveStation, setLiveStation] = useState<Station | null>(null);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricsTimed, setLyricsTimed] = useState(false);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [favs, setFavs] = useState<string[]>(() => lsRead(LS.favs, []));
  const [history, setHistory] = useState<HistoryItem[]>(() => lsRead(LS.history, []));

  const activeLyric = useMemo(
    () => (lyricsTimed ? activeLineIndex(lyrics, currentTime) : -1),
    [lyrics, lyricsTimed, currentTime],
  );

  const loadTracks = useCallback(async () => {
    setTracksLoading(true);
    setTracksError(null);
    try {
      setTracks(await getTracks());
    } catch (err) {
      setTracksError(err instanceof Error ? err.message : 'No se pudo cargar la biblioteca');
    } finally {
      setTracksLoading(false);
    }
  }, []);

  const loadLyrics = useCallback(async (track: Track) => {
    setLyrics([]);
    setLyricsTimed(false);
    setLyricsLoading(true);
    try {
      const detail = await getTrack(track.id);
      const parsed = parseLyrics(detail.lyrics);
      setLyrics(parsed.lines);
      setLyricsTimed(parsed.timed);
    } catch {
      setLyrics([]);
      setLyricsTimed(false);
    } finally {
      setLyricsLoading(false);
    }
  }, []);

  const pushHistory = useCallback((t: Track) => {
    setHistory((prev) => {
      const item: HistoryItem = {
        id: t.id,
        title: t.title,
        artist: t.artist,
        album: t.album,
        genre: t.genre,
        duration: t.duration,
        playedAt: new Date().toISOString(),
      };
      const next = [item, ...prev].slice(0, 50);
      lsWrite(LS.history, next);
      return next;
    });
  }, []);

  const playTrack = useCallback(
    (id: number | string, opts?: { queueIds?: string[] }) => {
      // Los invitados no reproducen audio en su dispositivo (igual que
      // en el vanilla): la música suena en el equipo del anfitrión.
      if (isGuest) return;
      const t = tracks.find((x) => String(x.id) === String(id));
      if (!t) return;
      let q = opts?.queueIds ? opts.queueIds.map(String) : queue;
      if (!q.length || q.indexOf(String(id)) === -1) {
        q = tracks.map((x) => String(x.id));
      }
      setQueue(q);
      setQueuePos(q.indexOf(String(id)));
      setLiveStation(null);
      setCurrent(t);
      setCurrentTime(0);
      const audio = audioRef.current;
      if (audio) {
        audio.src = streamUrl(t.id);
        void audio.play().catch(() => {});
      }
      pushHistory(t);
      void loadLyrics(t);
    },
    [isGuest, tracks, queue, pushHistory, loadLyrics],
  );

  const playRadioStation = useCallback((station: Station) => {
    if (isGuest) return;
    setLiveStation(station);
    lsWrite(LS.radio, '1');
    const fake: Track = {
      id: `radio:${station.id}`,
      title: station.name,
      artist: [station.country, station.bitrate ? `${station.bitrate} kbps` : '', ...(station.tags || []).slice(0, 1)]
        .filter(Boolean)
        .join(' · '),
      album: '',
      duration: null,
      format: undefined,
      live: true,
    };
    setCurrent(fake);
    setQueue([]);
    setQueuePos(-1);
    setLyrics([]);
    setLyricsTimed(false);
    const audio = audioRef.current;
    if (audio) {
      audio.src = station.url;
      void audio.play().catch(() => {});
    }
  }, [isGuest]);

  const stopRadio = useCallback(() => setLiveStation(null), []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    if (audio.paused) void audio.play().catch(() => {});
    else audio.pause();
  }, [current]);

  const next = useCallback(
    (auto = false) => {
      if (!queue.length) return;
      if (auto && repeat === 2) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          void audio.play().catch(() => {});
        }
        return;
      }
      let nextPos: number;
      if (shuffle && queue.length > 1) {
        do {
          nextPos = Math.floor(Math.random() * queue.length);
        } while (nextPos === queuePos);
      } else {
        nextPos = queuePos + 1;
      }
      if (nextPos >= queue.length) {
        if (repeat === 1) nextPos = 0;
        else return;
      }
      playTrack(queue[nextPos]);
    },
    [queue, queuePos, repeat, shuffle, playTrack],
  );

  const prev = useCallback(() => {
    if (!queue.length) return;
    const prevPos = queuePos - 1;
    if (prevPos < 0) return;
    playTrack(queue[prevPos]);
  }, [queue, queuePos, playTrack]);

  const seek = useCallback((t: number) => {
    const audio = audioRef.current;
    if (audio && current && !current.live) {
      // Sin metadatos (stream caído) asignar currentTime puede lanzar:
      // el estado igual avanza para que la letra siga al seek pedido.
      try {
        audio.currentTime = t;
      } catch {
        /* sin audio cargado */
      }
      setCurrentTime(t);
    }
  }, [current]);

  const seekFraction = useCallback(
    (f: number) => {
      const audio = audioRef.current;
      if (audio && audio.duration) seek(f * audio.duration);
    },
    [seek],
  );

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    const audio = audioRef.current;
    if (audio) audio.volume = v;
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(() => setRepeat((r) => ((r + 1) % 3) as 0 | 1 | 2), []);

  const toggleFav = useCallback((id: number | string) => {
    setFavs((prev) => {
      const key = String(id);
      const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key];
      lsWrite(LS.favs, next);
      return next;
    });
  }, []);

  const isFav = useCallback((id: number | string) => favs.includes(String(id)), [favs]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    lsWrite(LS.history, []);
  }, []);

  // Eventos del <audio>: reproducir/pausar, tiempo, fin de canción.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onMeta = () => setDuration(audio.duration || 0);
    const onEnded = () => {
      if (!liveStation) next(true);
    };
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('ended', onEnded);
    };
  }, [next, liveStation]);

  const value = useMemo<PlayerState>(
    () => ({
      tracks,
      tracksLoading,
      tracksError,
      loadTracks,
      current,
      playing,
      currentTime,
      duration,
      volume,
      shuffle,
      repeat,
      queue,
      queuePos,
      liveStation,
      lyrics,
      lyricsTimed,
      lyricsLoading,
      activeLyric,
      favs,
      history,
      playTrack,
      playRadioStation,
      toggle,
      next,
      prev,
      seek,
      seekFraction,
      setVolume,
      toggleShuffle,
      cycleRepeat,
      toggleFav,
      isFav,
      clearHistory,
      stopRadio,
      audioRef,
    }),
    [
      tracks, tracksLoading, tracksError, loadTracks, current, playing, currentTime,
      duration, volume, shuffle, repeat, queue, queuePos, liveStation, lyrics,
      lyricsTimed, lyricsLoading, activeLyric, favs, history, playTrack,
      playRadioStation, toggle, next, prev, seek, seekFraction, setVolume,
      toggleShuffle, cycleRepeat, toggleFav, isFav, clearHistory, stopRadio,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      {/* Un solo <audio> para toda la app, como en el vanilla. */}
      <audio ref={audioRef} preload="metadata" data-testid="audio" />
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerState {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer fuera de PlayerProvider');
  return ctx;
}
