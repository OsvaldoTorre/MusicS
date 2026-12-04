import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LyricsBox } from './LyricsBox';

const LINES = [
  { t: 0, text: 'Primera línea' },
  { t: 5, text: 'Segunda línea' },
  { t: 10, text: 'Tercera línea' },
];

describe('LyricsBox', () => {
  it('resalta la línea activa', () => {
    render(<LyricsBox lines={LINES} activeIdx={1} timed loading={false} />);
    const active = screen.getByText('Segunda línea').closest('.line');
    expect(active).toHaveClass('active');
    expect(screen.getByText('Primera línea').closest('.line')).not.toHaveClass('active');
  });

  it('tocar una línea temporizada salta a ese momento', () => {
    const onSeek = vi.fn();
    render(<LyricsBox lines={LINES} activeIdx={0} timed loading={false} seekable onSeek={onSeek} />);
    fireEvent.click(screen.getByText('Tercera línea'));
    expect(onSeek).toHaveBeenCalledWith(10);
  });

  it('sin letra muestra el mensaje y no rompe', () => {
    render(<LyricsBox lines={[]} activeIdx={-1} timed={false} loading={false} />);
    expect(screen.getByText('Esta canción no tiene letra disponible.')).toBeInTheDocument();
  });

  it('en modo Dúo muestra a quién le toca', () => {
    render(<LyricsBox lines={LINES} activeIdx={0} timed loading={false} duo partner="Diego" />);
    expect(screen.getAllByText('Tú')).toHaveLength(2);
    expect(screen.getByText('Diego')).toBeInTheDocument();
  });
});
