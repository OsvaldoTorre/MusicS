import { describe, expect, it } from 'vitest';
import { classifyRelease, fmt, gradientFor, groupReleases, seededShuffle } from './utils';

describe('fmt', () => {
  it('formatea minutos:segundos', () => {
    expect(fmt(0)).toBe('0:00');
    expect(fmt(65)).toBe('1:05');
    expect(fmt(null)).toBe('0:00');
  });
});

describe('gradientFor', () => {
  it('es determinista para la misma clave', () => {
    expect(gradientFor('Ana Bárbara')).toBe(gradientFor('Ana Bárbara'));
    expect(gradientFor('Ana Bárbara')).toContain('linear-gradient');
  });
});

describe('seededShuffle', () => {
  it('con la misma semilla da el mismo orden', () => {
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(arr, 42)).toEqual(seededShuffle(arr, 42));
    expect(seededShuffle(arr, 42)).not.toEqual(arr);
  });
});

describe('classifyRelease (igual que web/app.js)', () => {
  it('bordes: 2 sencillo, 3 EP, 6 EP, 7+35min álbum, 7+25min EP', () => {
    expect(classifyRelease(2, 600)).toBe('Sencillo');
    expect(classifyRelease(3, 600)).toBe('EP');
    expect(classifyRelease(6, 1500)).toBe('EP');
    expect(classifyRelease(7, 2100)).toBe('Álbum');
    expect(classifyRelease(7, 1500)).toBe('EP');
  });
});

describe('groupReleases', () => {
  it('agrupa por álbum y deja sin álbum como sencillo propio', () => {
    const tracks = [
      { id: 1, title: 'A1', album: 'Disco', duration: 200 },
      { id: 2, title: 'A2', album: 'Disco', duration: 200 },
      { id: 3, title: 'Suelta', album: '', duration: 180 },
    ];
    const releases = groupReleases(tracks);
    expect(releases).toHaveLength(2);
    expect(releases.find((r) => r.name === 'Disco')?.type).toBe('Sencillo');
    expect(releases.find((r) => r.name === 'Suelta')?.type).toBe('Sencillo');
  });
});
