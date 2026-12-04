// Letras LRC, portado de web/app.js (mismo formato y reglas).
// Una línea "[mm:ss.xx] texto" es temporizada; las demás son texto plano.

export interface LyricLine {
  t: number | null;
  text: string;
}

export interface ParsedLyrics {
  lines: LyricLine[];
  timed: boolean;
}

export function parseLyrics(raw: string | null | undefined): ParsedLyrics {
  const text = String(raw || '');
  const lines: LyricLine[] = [];
  let timed = false;
  text.split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (m) {
      timed = true;
      lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3] || '' });
    } else if (line.trim() !== '') {
      lines.push({ t: null, text: line.trim() });
    }
  });
  return { lines, timed: timed && lines.some((l) => l.t !== null) };
}

// Índice de la línea activa para un instante: la última con t <= now.
// -1 si todavía no empezó ninguna línea.
export function activeLineIndex(lines: LyricLine[], now: number): number {
  let idx = -1;
  lines.forEach((l, i) => {
    if (l.t != null && l.t <= now) idx = i;
  });
  return idx;
}

// Dúo (igual que en el vanilla): cada 4ª línea o estribillo/coro es
// "¡Juntos!", las pares son "Tú" y las impares el/la compañero/a.
export function duoAssignment(
  idx: number,
  text: string,
  partner: string,
): { who: string; cls: string; key: string } {
  const low = String(text || '').toLowerCase();
  if (idx % 4 === 3 || low.includes('estribillo') || low.includes('coro')) {
    return { who: '¡Juntos!', cls: 'duo-together', key: 'together' };
  }
  if (idx % 2 === 0) return { who: 'Tú', cls: 'duo-you', key: 'you' };
  return { who: partner, cls: 'duo-partner', key: 'partner' };
}
