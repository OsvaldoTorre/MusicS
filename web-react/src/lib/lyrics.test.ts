import { describe, expect, it } from 'vitest';
import { activeLineIndex, duoAssignment, parseLyrics } from './lyrics';

describe('parseLyrics', () => {
  it('parsea LRC temporizado', () => {
    const { lines, timed } = parseLyrics('[00:01.00] Hola\n[00:05.50] Mundo\n');
    expect(timed).toBe(true);
    expect(lines).toEqual([
      { t: 1, text: 'Hola' },
      { t: 5.5, text: 'Mundo' },
    ]);
  });

  it('la letra plana no es temporizada', () => {
    const { lines, timed } = parseLyrics('Hola\nMundo\n');
    expect(timed).toBe(false);
    expect(lines).toEqual([
      { t: null, text: 'Hola' },
      { t: null, text: 'Mundo' },
    ]);
  });

  it('ignora líneas vacías y sin letra devuelve vacío', () => {
    expect(parseLyrics('')).toEqual({ lines: [], timed: false });
    expect(parseLyrics(null)).toEqual({ lines: [], timed: false });
  });
});

describe('activeLineIndex', () => {
  const lines = [
    { t: 1, text: 'a' },
    { t: 5, text: 'b' },
    { t: 10, text: 'c' },
  ];
  it('devuelve -1 antes de la primera línea', () => {
    expect(activeLineIndex(lines, 0)).toBe(-1);
  });
  it('avanza con el tiempo y se queda en la última', () => {
    expect(activeLineIndex(lines, 1)).toBe(0);
    expect(activeLineIndex(lines, 7)).toBe(1);
    expect(activeLineIndex(lines, 99)).toBe(2);
  });
});

describe('duoAssignment', () => {
  it('cada 4ª línea o coro es juntos', () => {
    expect(duoAssignment(3, 'algo', 'Diego').who).toBe('¡Juntos!');
    expect(duoAssignment(0, 'esto es el coro', 'Diego').who).toBe('¡Juntos!');
  });
  it('pares Tú, impares el compañero', () => {
    expect(duoAssignment(0, 'x', 'Diego').who).toBe('Tú');
    expect(duoAssignment(1, 'x', 'Diego').who).toBe('Diego');
  });
});
