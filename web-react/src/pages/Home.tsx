import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrackCard } from '../components/TrackRow';
import { gradientFor, hashStr, seededShuffle, todayKey } from '../lib/utils';
import { usePlayer } from '../state/player';

export function HomePage() {
  const { tracks, tracksLoading, tracksError, loadTracks, playTrack, history } = usePlayer();
  const navigate = useNavigate();

  useEffect(() => {
    if (!tracks.length && !tracksLoading) void loadTracks();
  }, [tracks.length, tracksLoading, loadTracks]);

  // Mixes diarios: un mix por género presente en la biblioteca, con la
  // misma semilla diaria que el vanilla (el mix de hoy es estable).
  const mixes = useMemo(() => {
    const genres = [...new Set(tracks.map((t) => (t.genre || '').trim()).filter(Boolean))];
    return genres.slice(0, 6).map((g) => ({
      genre: g,
      tracks: seededShuffle(
        tracks.filter((t) => (t.genre || '') === g),
        hashStr(todayKey() + g),
      ).slice(0, 10),
    }));
  }, [tracks]);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    return history
      .map((h) => tracks.find((t) => String(t.id) === String(h.id)))
      .filter((t): t is NonNullable<typeof t> => !!t)
      .filter((t) => {
        if (seen.has(String(t.id))) return false;
        seen.add(String(t.id));
        return true;
      })
      .slice(0, 12);
  }, [history, tracks]);

  const playMix = (genre: string) => {
    const list = tracks.filter((t) => (t.genre || '') === genre);
    if (!list.length) return;
    const ordered = seededShuffle(list, hashStr(todayKey() + genre));
    playTrack(ordered[0].id, { queueIds: ordered.map((t) => String(t.id)) });
  };

  return (
    <section className="view">
      <div className="topbar">
        <input
          type="search"
          placeholder="Buscar canción, artista o álbum"
          aria-label="Buscar"
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigate(`/buscar?q=${encodeURIComponent(e.currentTarget.value)}`);
          }}
        />
      </div>
      <h2>Escuchado recientemente</h2>
      {recent.length ? (
        <div className="cards" data-testid="recent-row">
          {recent.map((t) => (
            <TrackCard key={t.id} track={t} onPlay={(tr) => playTrack(tr.id)} />
          ))}
        </div>
      ) : (
        <p className="muted">Todavía no escuchaste nada. Reproducí una canción y aparecerá acá.</p>
      )}
      <h2>Tu biblioteca</h2>
      {tracksLoading ? <p className="muted">Cargando biblioteca…</p> : null}
      {tracksError ? <p className="err" role="alert">{tracksError}</p> : null}
      {!tracksLoading && !tracks.length && !tracksError ? (
        <p className="muted">No hay canciones en tu biblioteca.</p>
      ) : null}
      <div className="cards" data-testid="library-grid">
        {tracks.map((t) => (
          <TrackCard key={t.id} track={t} onPlay={(tr) => playTrack(tr.id)} />
        ))}
      </div>
      <h2>Mixes diarios</h2>
      <div className="cards">
        {mixes.map((m) => (
          <button type="button" key={m.genre} className="card" onClick={() => playMix(m.genre)}>
            <span className="cover" style={{ background: gradientFor(m.genre) }}>
              <span aria-hidden="true">{m.genre.charAt(0).toUpperCase()}</span>
            </span>
            <span className="card-title">Mix {m.genre}</span>
            <br />
            <span className="card-sub">{m.tracks.length} canciones</span>
          </button>
        ))}
      </div>
    </section>
  );
}
