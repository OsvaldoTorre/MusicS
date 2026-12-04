import { useNavigate } from 'react-router-dom';
import { BackButton } from '../components/Layout';
import { LyricsBox } from '../components/LyricsBox';
import { Cover } from '../components/Cover';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { fmt } from '../lib/utils';
import { usePlayer } from '../state/player';

// Reproductor completo: controles, cola, letra sincronizada estilo
// Spotify (línea activa resaltada, auto-scroll, tocar una línea salta
// a ese momento) y botón de Karaoke que abre el karaoke con esa canción.
export function PlayerPage() {
  const {
    current, playing, toggle, next, prev, shuffle, repeat, toggleShuffle, cycleRepeat,
    currentTime, duration, seek, seekFraction, volume, setVolume, queue, queuePos,
    tracks, playTrack, lyrics, lyricsTimed, lyricsLoading, activeLyric,
    toggleFav, isFav, liveStation,
  } = usePlayer();
  const navigate = useNavigate();

  const queueTracks = queue
    .map((id) => tracks.find((t) => String(t.id) === String(id)))
    .filter((t): t is NonNullable<typeof t> => !!t);

  return (
    <section className="view">
      <BackButton />
      <h2>Reproductor</h2>
      <div className="full-player">
        <Cover track={current} size="big" className="full-cover" />
        <div className="full-info">
          <h3 data-testid="full-title">{current ? current.title : 'Sin canción'}</h3>
          <p className="muted">
            {current ? (current.artist || 'Artista desconocido') : ''}
            {current?.album ? ` · ${current.album}` : ''}
          </p>
          <p>
            {current?.format ? <span className="badge">{String(current.format).toUpperCase()}</span> : null}{' '}
            <span className="muted">{current ? (current.live ? 'EN VIVO' : fmt(current.duration)) : ''}</span>
          </p>
          <div className="eq" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span>
          </div>
          <div className="progress full-progress">
            <span>{fmt(currentTime)}</span>
            <input
              type="range"
              min="0"
              max="100"
              step="0.1"
              value={duration ? (currentTime / duration) * 100 : 0}
              disabled={!current || !!current.live}
              aria-label="Progreso"
              onChange={(e) => seekFraction(Number(e.target.value) / 100)}
            />
            <span>{current?.live ? 'EN VIVO' : fmt(duration || current?.duration)}</span>
          </div>
          <div className="controls full-controls">
            <button type="button" title="Aleatorio" aria-label="Aleatorio" className={shuffle ? 'active-toggle' : ''} onClick={toggleShuffle}>
              <Icon name="shuffle" />
            </button>
            <button type="button" title="Anterior" aria-label="Anterior" onClick={prev}>
              <Icon name="prev" />
            </button>
            <button type="button" title="Reproducir o pausar" aria-label="Reproducir o pausar" onClick={toggle}>
              <Icon name={playing ? 'pause' : 'play'} />
            </button>
            <button type="button" title="Siguiente" aria-label="Siguiente" onClick={() => next()}>
              <Icon name="next" />
            </button>
            <button type="button" title={repeat === 2 ? 'Repetir una' : repeat === 1 ? 'Repetir todo' : 'Repetir'} aria-label="Repetir" className={repeat > 0 ? 'active-toggle' : ''} onClick={cycleRepeat}>
              <Icon name="repeat" />
            </button>
          </div>
          <div className="full-extra">
            {current && !String(current.id).startsWith('radio:') ? (
              <button type="button" className="ghost" onClick={() => toggleFav(current.id)}>
                <Icon name="heart" /> {isFav(current.id) ? 'En favoritos' : 'Favorito'}
              </button>
            ) : null}
            <label className="sleep">
              Volumen:
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(volume * 100)}
                aria-label="Volumen"
                onChange={(e) => setVolume(Number(e.target.value) / 100)}
              />
            </label>
          </div>
        </div>
      </div>
      <h3>Cola</h3>
      <p className="muted">Tocá una canción de la cola para saltar a ella.</p>
      <ul className="track-list">
        {queueTracks.map((t, i) => (
          <TrackRow key={t.id} track={t} playing={i === queuePos} onPlay={(tr) => playTrack(tr.id)} />
        ))}
        {!queueTracks.length ? <p className="muted">La cola está vacía.</p> : null}
      </ul>
      <div className="lyrics-head">
        <h3>Letra</h3>
        {current ? (
          <button
            type="button"
            className="ghost"
            data-testid="karaoke-btn"
            onClick={() => navigate('/karaoke')}
          >
            <Icon name="mic" /> Karaoke
          </button>
        ) : null}
      </div>
      {liveStation ? (
        <p className="muted">Radio en vivo: sin letra sincronizada.</p>
      ) : (
        <LyricsBox
          lines={lyrics}
          activeIdx={activeLyric}
          timed={lyricsTimed}
          loading={lyricsLoading}
          seekable
          onSeek={seek}
          testId="player-lyrics"
        />
      )}
    </section>
  );
}
