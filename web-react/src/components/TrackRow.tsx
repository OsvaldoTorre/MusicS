import type { Track } from '../api/client';
import { fmt } from '../lib/utils';
import { usePlayer } from '../state/player';
import { Cover } from './Cover';
import { Icon } from './icons';

export function TrackRow({
  track,
  playing,
  onPlay,
  extra,
}: {
  track: Track;
  playing?: boolean;
  onPlay?: (t: Track) => void;
  extra?: React.ReactNode;
}) {
  const { toggleFav, isFav } = usePlayer();
  const faved = isFav(track.id);
  return (
    <li data-id={String(track.id)} className={playing ? 'playing' : ''} onClick={() => onPlay?.(track)}>
      <Cover track={track} size="thumb" />
      <span className="meta">
        <span className="t">{track.title}</span>
        <br />
        <span className="s">{track.artist || 'Artista desconocido'}</span>
      </span>
      {track.format ? <span className="badge">{String(track.format).toUpperCase()}</span> : null}
      <span className="d">{fmt(track.duration)}</span>
      <button
        type="button"
        className={`row-btn${faved ? ' faved' : ''}`}
        aria-label="Favorito"
        onClick={(e) => {
          e.stopPropagation();
          toggleFav(track.id);
        }}
      >
        <Icon name="heart" />
      </button>
      {extra}
    </li>
  );
}

export function TrackCard({
  track,
  onPlay,
}: {
  track: Track;
  onPlay?: (t: Track) => void;
}) {
  return (
    <button type="button" className="card" onClick={() => onPlay?.(track)}>
      <Cover track={track} />
      <span className="card-title">{track.title}</span>
      <br />
      <span className="card-sub">{track.artist || 'Artista desconocido'}</span>
      {track.album ? (
        <>
          <br />
          <span className="card-sub">{track.album}</span>
        </>
      ) : null}
    </button>
  );
}
