import { Link } from 'react-router-dom';
import { fmt } from '../lib/utils';
import { usePlayer } from '../state/player';
import { Cover } from './Cover';
import { Icon } from './icons';

// Mini-reproductor persistente. Oculto cuando no hay canción
// seleccionada: el layout deja de reservar su espacio (clase no-track
// en #app, igual que en el vanilla).
export function MiniPlayer() {
  const { current, playing, toggle, next, prev, shuffle, repeat, toggleShuffle, cycleRepeat, currentTime, duration, seekFraction, toggleFav, isFav, liveStation, volume, setVolume } = usePlayer();
  if (!current) return null;
  const faved = !String(current.id).startsWith('radio:') && isFav(current.id);
  return (
    <footer id="playerBar" data-testid="mini-player">
      <Link to="/reproductor" id="barNow" className="bar-now" title="Abrir reproductor">
        <Cover track={current} size="small" className="bar-cover" />
        <span className="bar-text">
          <span id="barTitle">{current.title}</span>
          <span id="barArtist" className="muted">{current.artist || 'Artista desconocido'}</span>
        </span>
        {liveStation ? <span className="live-badge">EN VIVO</span> : null}
      </Link>
      <div className="bar-controls">
        <button type="button" id="barShuffle" title="Aleatorio" aria-label="Aleatorio" className={shuffle ? 'active-toggle' : ''} onClick={toggleShuffle}>
          <Icon name="shuffle" />
        </button>
        <button type="button" id="barPrev" title="Anterior" aria-label="Anterior" onClick={prev}>
          <Icon name="prev" />
        </button>
        <button type="button" id="barPlayPause" title="Reproducir o pausar" aria-label="Reproducir o pausar" onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <button type="button" id="barNext" title="Siguiente" aria-label="Siguiente" onClick={() => next()}>
          <Icon name="next" />
        </button>
        <button type="button" id="barRepeat" title={repeat === 2 ? 'Repetir una' : repeat === 1 ? 'Repetir todo' : 'Repetir'} aria-label="Repetir" className={repeat > 0 ? 'active-toggle' : ''} onClick={cycleRepeat}>
          <Icon name="repeat" />
        </button>
      </div>
      <div className="bar-progress">
        <span id="barCur">{fmt(currentTime)}</span>
        <input
          id="barSeek"
          type="range"
          min="0"
          max="100"
          step="0.1"
          value={duration ? (currentTime / duration) * 100 : 0}
          disabled={!!current.live}
          aria-label="Progreso"
          onChange={(e) => seekFraction(Number(e.target.value) / 100)}
        />
        <span id="barDur">{current.live ? 'EN VIVO' : fmt(duration || current.duration)}</span>
        {current.format ? <span className="badge">{String(current.format).toUpperCase()}</span> : null}
      </div>
      <div className="bar-side">
        <button
          type="button"
          title="Favorito"
          aria-label="Favorito"
          className={faved ? 'faved' : ''}
          onClick={() => toggleFav(current.id)}
        >
          <Icon name="heart" />
        </button>
        <span className="vol">
          <Icon name="volume" />
          <input type="range" min="0" max="100" value={Math.round(volume * 100)} aria-label="Volumen" onChange={(e) => setVolume(Number(e.target.value) / 100)} />
        </span>
      </div>
    </footer>
  );
}
