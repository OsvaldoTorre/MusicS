import { useEffect, useRef } from 'react';
import { duoAssignment } from '../lib/lyrics';
import type { LyricLine } from '../lib/lyrics';

// Caja de letra compartida por el Reproductor y el Karaoke.
// - Línea activa resaltada y con auto-scroll centrado.
// - Si la línea tiene tiempo (data-t), tocarla salta a ese momento
//   (como en Spotify); las letras planas no se pueden tocar.
export function LyricsBox({
  lines,
  activeIdx,
  timed,
  loading,
  seekable,
  onSeek,
  duo,
  partner,
  testId,
}: {
  lines: LyricLine[];
  activeIdx: number;
  timed: boolean;
  loading: boolean;
  seekable?: boolean;
  onSeek?: (t: number) => void;
  duo?: boolean;
  partner?: string;
  testId?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeIdx < 0) return;
    const el = boxRef.current?.querySelector<HTMLElement>(`.line[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: 'center' });
  }, [activeIdx]);

  if (loading) return <div className="lyrics" data-testid={testId}><p className="muted">Cargando letra…</p></div>;
  if (!lines.length) {
    return (
      <div className="lyrics" data-testid={testId}>
        <p>Esta canción no tiene letra disponible.</p>
      </div>
    );
  }
  return (
    <div className="lyrics" ref={boxRef} data-testid={testId}>
      {lines.map((l, i) => {
        const a = duo ? duoAssignment(i, l.text, partner || 'María') : null;
        const clickable = seekable && timed && l.t != null;
        return (
          <div
            key={i}
            className={`line${i === activeIdx ? ' active' : ''}${a ? ` ${a.cls}` : ''}${clickable ? ' seekable' : ''}`}
            data-idx={i}
            data-t={l.t != null ? String(l.t) : undefined}
            onClick={() => {
              if (clickable && onSeek) onSeek(l.t as number);
            }}
          >
            {a ? <span className="who">{a.who}</span> : null}
            <span>{l.text || '…'}</span>
          </div>
        );
      })}
    </div>
  );
}
