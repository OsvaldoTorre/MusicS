import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { createDownloadRequest, listMyDownloadRequests } from '../api/client';
import type { DownloadRequest } from '../api/client';
import { BackButton } from '../components/Layout';
import { TrackRow } from '../components/TrackRow';
import { gradientFor } from '../lib/utils';
import { useAuth } from '../state/auth';
import { usePlayer } from '../state/player';

type Filter = 'todo' | 'artista' | 'album' | 'genero';

export function SearchPage() {
  const { tracks, tracksLoading, loadTracks, playTrack } = usePlayer();
  const { isGuest } = useAuth();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [filter, setFilter] = useState<Filter>('todo');
  const [genre, setGenre] = useState('');
  const [myRequests, setMyRequests] = useState<DownloadRequest[]>([]);
  const [requestTool, setRequestTool] = useState('yt-dlp');
  const [requestMsg, setRequestMsg] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);

  useEffect(() => {
    if (!tracks.length && !tracksLoading) void loadTracks();
  }, [tracks.length, tracksLoading, loadTracks]);

  useEffect(() => {
    if (isGuest) return;
    listMyDownloadRequests().then(setMyRequests).catch(() => {});
  }, [isGuest]);

  const genres = useMemo(
    () => [...new Set(tracks.map((t) => (t.genre || '').trim()).filter(Boolean))].sort(),
    [tracks],
  );

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q && !genre) return tracks;
    return tracks.filter((t) => {
      if (genre && (t.genre || '') !== genre) return false;
      if (!q) return true;
      if (filter === 'artista') return (t.artist || '').toLowerCase().includes(q);
      if (filter === 'album') return (t.album || '').toLowerCase().includes(q);
      if (filter === 'genero') return (t.genre || '').toLowerCase().includes(q);
      return (
        (t.title || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q) ||
        (t.genre || '').toLowerCase().includes(q)
      );
    });
  }, [tracks, q, filter, genre]);

  const artists = useMemo(() => {
    if (!q) return [];
    const names = [...new Set(results.map((t) => (t.artist || '').trim()).filter(Boolean))];
    return names.slice(0, 12);
  }, [q, results]);

  const notFound = q.length > 0 && results.length === 0 && !tracksLoading;

  const requestDownload = async () => {
    setRequestMsg('');
    setRequestBusy(true);
    try {
      const created = await createDownloadRequest(query.trim(), requestTool);
      setMyRequests((prev) => [created, ...prev]);
      setRequestMsg(
        created.status === 'approved'
          ? 'Solicitud aprobada: la descarga ya empezó.'
          : 'Solicitud enviada. Queda pendiente de aprobación del admin.',
      );
    } catch (err) {
      setRequestMsg(err instanceof Error ? err.message : 'No se pudo crear la solicitud.');
    } finally {
      setRequestBusy(false);
    }
  };

  return (
    <section className="view">
      <BackButton />
      <h2>Buscar</h2>
      <div className="search-row">
        <input
          type="search"
          placeholder="Buscar canción, artista, álbum o género"
          aria-label="Buscar"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setParams(e.target.value ? { q: e.target.value } : {}, { replace: true });
          }}
        />
      </div>
      <div className="chips" role="group" aria-label="Filtrar por">
        {(
          [
            ['todo', 'Todo'],
            ['artista', 'Artista'],
            ['album', 'Álbum'],
            ['genero', 'Género'],
          ] as Array<[Filter, string]>
        ).map(([f, label]) => (
          <button
            key={f}
            type="button"
            className={`chip${filter === f ? ' active' : ''}`}
            onClick={() => setFilter(f)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="chips">
        {genres.map((g) => (
          <button
            key={g}
            type="button"
            className={`chip${genre === g ? ' active' : ''}`}
            onClick={() => setGenre((prev) => (prev === g ? '' : g))}
          >
            {g}
          </button>
        ))}
      </div>
      {artists.length > 0 ? (
        <>
          <h3>Artistas</h3>
          <div className="cards">
            {artists.map((name) => (
              <Link key={name} className="card" to={`/artista/${encodeURIComponent(name)}`}>
                <span className="cover" style={{ background: gradientFor(name) }}>
                  <span aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
                </span>
                <span className="card-title">{name}</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}
      <ul className="track-list" data-testid="search-results">
        {results.map((t) => (
          <TrackRow key={t.id} track={t} onPlay={(tr) => playTrack(tr.id)} />
        ))}
      </ul>
      {!results.length && !tracksLoading ? (
        <p className="muted">No hay canciones que coincidan.</p>
      ) : null}
      {notFound && !isGuest ? (
        <div className="party-box" data-testid="request-not-found">
          <h3>No está en tu biblioteca</h3>
          <p className="muted">
            No encontramos <strong>{query.trim()}</strong> en tu biblioteca. Pedí que se busque y
            se descargue: queda como Opus a 192 kbps y aparece acá cuando termine.
          </p>
          <div className="inline-form">
            <select
              value={requestTool}
              onChange={(e) => setRequestTool(e.target.value)}
              aria-label="Herramienta de descarga"
            >
              <option value="yt-dlp">yt-dlp (YouTube)</option>
              <option value="spotdl">spotdl (Spotify)</option>
            </select>
            <button type="button" disabled={requestBusy} onClick={requestDownload}>
              Buscar y descargar
            </button>
          </div>
          <p className="err" role="status">{requestMsg}</p>
        </div>
      ) : null}
      {myRequests.length > 0 ? (
        <>
          <h3>Mis solicitudes de descarga</h3>
          <ul className="track-list">
            {myRequests.map((r) => (
              <li key={r.id}>
                <span className="meta">
                  <span className="t">{r.query}</span>
                  <br />
                  <span className="s">{r.status}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
