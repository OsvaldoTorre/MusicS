import { useState } from 'react';
import { coverUrl, readGuest } from '../api/client';
import type { Track } from '../api/client';
import { gradientFor } from '../lib/utils';

// Portada: img real de /api/cover/:id; si da 404, se quita la img y
// queda el degradado determinista con la inicial (igual que el vanilla).
export function Cover({
  track,
  size,
  className,
}: {
  track: Track | null | undefined;
  size?: 'small' | 'thumb' | 'big' | '';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const key = `${track?.album || ''}|${track?.artist || ''}|${track?.title || ''}`;
  const initial = (track?.title || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      className={`cover ${size || ''} ${className || ''}`}
      style={{ background: gradientFor(key) }}
    >
      <span aria-hidden="true">{initial}</span>
      {track && !failed && !String(track.id).startsWith('radio:') && (
        <img
          src={coverUrl(track.id, readGuest())}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
