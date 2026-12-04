import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  cleanVideoTitle,
  parseTitleArtist,
  pickBestRecording,
  enrichItem,
  tagOpusFile,
} from '../src/enrich.js';

// Respuesta simulada de MusicBrainz, modelada sobre la real para
// "Amor Prohibido" de Selena: la primera grabación solo aparece en un
// recopilatorio, la segunda en un álbum de estudio.
const MB_SELENA = {
  recordings: [
    {
      title: 'Amor prohibido',
      'artist-credit': [{ name: 'Selena', artist: { name: 'Selena' } }],
      releases: [{
        title: 'VH1: Las 100 + grandiosas canciones de los 90s en español',
        'release-group': {
          title: 'VH1: Las 100 + grandiosas canciones de los 90s en español',
          'primary-type': 'Other',
          'secondary-types': ['Compilation'],
        },
      }],
    },
    {
      title: 'Amor prohibido',
      'artist-credit': [{ name: 'Selena', artist: { name: 'Selena' } }],
      releases: [{
        title: 'Dreaming Of You (30th Anniversary/Remastered 2025)',
        'release-group': {
          title: 'Dreaming Of You',
          'primary-type': 'Album',
          'secondary-types': [],
        },
      }],
    },
  ],
};

test('cleanVideoTitle quita sufijos de video y deja la canción', () => {
  assert.equal(cleanVideoTitle('Selena - Amor Prohibido (Official Video)'), 'Selena - Amor Prohibido');
  assert.equal(cleanVideoTitle('Amor Prohibido [Official Audio]'), 'Amor Prohibido');
  assert.equal(cleanVideoTitle('Amor Prohibido (Video Oficial)'), 'Amor Prohibido');
  assert.equal(cleanVideoTitle('Amor Prohibido (Lyric Video)'), 'Amor Prohibido');
  assert.equal(cleanVideoTitle('Amor Prohibido (HD)'), 'Amor Prohibido');
  assert.equal(cleanVideoTitle('Amor Prohibido (En Vivo)'), 'Amor Prohibido (En Vivo)');
  assert.equal(cleanVideoTitle('Amor Prohibido (feat. Alguien)'), 'Amor Prohibido (feat. Alguien)');
  assert.equal(cleanVideoTitle('  Amor Prohibido  '), 'Amor Prohibido');
});

test('parseTitleArtist separa "Artista - Título" con guion y rayas', () => {
  assert.deepEqual(parseTitleArtist('Selena - Amor Prohibido'), { artist: 'Selena', title: 'Amor Prohibido' });
  assert.deepEqual(parseTitleArtist('Selena – Amor Prohibido'), { artist: 'Selena', title: 'Amor Prohibido' });
  assert.deepEqual(parseTitleArtist('Selena — Amor Prohibido'), { artist: 'Selena', title: 'Amor Prohibido' });
  assert.deepEqual(
    parseTitleArtist('Selena - Amor Prohibido (Official Video)'),
    { artist: 'Selena', title: 'Amor Prohibido' },
  );
  assert.equal(parseTitleArtist('Amor Prohibido'), null);
  assert.equal(parseTitleArtist(' - Amor Prohibido'), null);
  assert.equal(parseTitleArtist('Selena - '), null);
  assert.equal(parseTitleArtist(''), null);
  assert.equal(parseTitleArtist(null), null);
});

test('pickBestRecording prefiere el álbum de estudio sobre el recopilatorio', () => {
  const best = pickBestRecording(MB_SELENA, 'Selena', 'Amor Prohibido');
  assert.equal(best.artist, 'Selena');
  assert.equal(best.album, 'Dreaming Of You (30th Anniversary/Remastered 2025)');
});

test('pickBestRecording prefiere el álbum homónimo', () => {
  const data = {
    recordings: [{
      title: 'Amor Prohibido',
      'artist-credit': [{ name: 'Selena', artist: { name: 'Selena' } }],
      releases: [
        {
          title: 'Dreaming Of You',
          'release-group': { title: 'Dreaming Of You', 'primary-type': 'Album', 'secondary-types': [] },
        },
        {
          title: 'Amor Prohibido',
          'release-group': { title: 'Amor Prohibido', 'primary-type': 'Album', 'secondary-types': [] },
        },
      ],
    }],
  };
  assert.equal(pickBestRecording(data, 'Selena', 'Amor Prohibido').album, 'Amor Prohibido');
});

test('pickBestRecording devuelve null si nada coincide con fiabilidad', () => {
  assert.equal(pickBestRecording(MB_SELENA, 'Otro Artista', 'Otra Canción'), null);
  assert.equal(pickBestRecording(MB_SELENA, 'Selena', 'Canción Inventada'), null);
  assert.equal(pickBestRecording({ recordings: [] }, 'Selena', 'Amor Prohibido'), null);
  assert.equal(pickBestRecording(null, 'Selena', 'Amor Prohibido'), null);
  // Solo el título coincide (sin artista): no alcanza.
  assert.equal(
    pickBestRecording(
      { recordings: [{ title: 'Amor Prohibido', 'artist-credit': [{ name: 'Alguien Más' }], releases: [] }] },
      'Selena',
      'Amor Prohibido',
    ),
    null,
  );
});

// fetch falso que devuelve la respuesta de MusicBrainz dada.
function fakeMbFetch(data) {
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls += 1;
    assert.ok(String(url).startsWith('https://musicbrainz.org/ws/2/recording/'));
    assert.ok(String(url).includes('fmt=json'));
    assert.match(options.headers['User-Agent'], /MusicS/);
    return { ok: true, json: async () => data };
  };
  return { fetchImpl, get calls() { return calls; } };
}

const noSleep = async () => {};

test('enrichItem parsea el título del canal y completa el álbum con MusicBrainz', async () => {
  const mb = fakeMbFetch(MB_SELENA);
  const out = await enrichItem(
    { title: 'Selena - Amor Prohibido (Official Video)', artist: 'SelenaVEVO', artistFromChannel: true, album: null },
    { fetchImpl: mb.fetchImpl, sleep: noSleep },
  );
  assert.deepEqual(out, {
    title: 'Amor Prohibido',
    artist: 'Selena',
    album: 'Dreaming Of You (30th Anniversary/Remastered 2025)',
  });
  assert.equal(mb.calls, 1);
});

test('enrichItem no toca nada si ya hay artista y álbum (sin llamar a MusicBrainz)', async () => {
  const mb = fakeMbFetch(MB_SELENA);
  const out = await enrichItem(
    { title: 'Amor Prohibido', artist: 'Selena', album: 'Amor Prohibido' },
    { fetchImpl: mb.fetchImpl, sleep: noSleep },
  );
  assert.deepEqual(out, { title: 'Amor Prohibido', artist: 'Selena', album: 'Amor Prohibido' });
  assert.equal(mb.calls, 0);
});

test('enrichItem no falla si MusicBrainz no devuelve nada o la red falla', async () => {
  const { fetchImpl } = fakeMbFetch({ recordings: [] });
  const out = await enrichItem(
    { title: 'Artista Raro - Canción Rara', artist: 'CanalRaro', artistFromChannel: true, album: null },
    { fetchImpl, sleep: noSleep },
  );
  assert.deepEqual(out, { title: 'Canción Rara', artist: 'Artista Raro', album: null });

  const failingFetch = async () => { throw new Error('sin red'); };
  const out2 = await enrichItem(
    { title: 'Artista Raro - Canción Rara', artist: 'CanalRaro', artistFromChannel: true, album: null },
    { fetchImpl: failingFetch, sleep: noSleep },
  );
  assert.deepEqual(out2, { title: 'Canción Rara', artist: 'Artista Raro', album: null });
});

test('enrichItem no reemplaza un artista real aunque el título tenga guion', async () => {
  const mb = fakeMbFetch(MB_SELENA);
  const out = await enrichItem(
    { title: 'Amor Prohibido - En Vivo', artist: 'Selena', album: null },
    { fetchImpl: mb.fetchImpl, sleep: noSleep },
  );
  // El artista real se respeta; el título queda como venía (no es
  // "Artista - Título" porque el artista ya estaba identificado).
  assert.equal(out.artist, 'Selena');
  assert.equal(out.title, 'Amor Prohibido - En Vivo');
  assert.equal(mb.calls, 1);
});

// Ejecutor falso que simula ffmpeg: copia el archivo de entrada al de
// salida, como haría una copia de audio con metadatos.
function fakeFfmpegRun() {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    assert.equal(cmd, 'ffmpeg');
    const input = args[args.indexOf('-i') + 1];
    const output = args.at(-1);
    await fs.copyFile(input, output);
    return { stdout: '', stderr: '' };
  };
  return { run, calls };
}

test('tagOpusFile llama a ffmpeg con los metadatos y reemplaza el archivo', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-enrich-'));
  const file = path.join(tmp, 'cancion.opus');
  await fs.writeFile(file, 'audio-falso');
  const { run, calls } = fakeFfmpegRun();
  const ok = await tagOpusFile(
    file,
    { title: 'Amor Prohibido', artist: 'Selena', album: 'Dreaming Of You' },
    run,
  );
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  const args = calls[0];
  assert.ok(args.includes('-c') && args.includes('copy'));
  assert.ok(args.includes('-map_metadata') && args.includes('-1'));
  assert.ok(args.includes('-metadata') && args.includes('title=Amor Prohibido'));
  assert.ok(args.includes('artist=Selena'));
  assert.ok(args.includes('album=Dreaming Of You'));
  assert.equal(await fs.readFile(file, 'utf8'), 'audio-falso');
  assert.equal(await fs.access(`${file}.tagged.opus`).then(() => true, () => false), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('tagOpusFile no hace nada sin metadatos y devuelve false si ffmpeg falla', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-enrich-'));
  const file = path.join(tmp, 'cancion.opus');
  await fs.writeFile(file, 'audio-falso');
  let calls = 0;
  const countingRun = async () => { calls += 1; return { stdout: '', stderr: '' }; };
  assert.equal(await tagOpusFile(file, {}, countingRun), false);
  assert.equal(calls, 0);

  const failingRun = async () => { throw new Error('ffmpeg falló'); };
  assert.equal(
    await tagOpusFile(file, { title: 'X', artist: 'Y' }, failingRun),
    false,
  );
  assert.equal(await fs.readFile(file, 'utf8'), 'audio-falso');
  assert.equal(await fs.access(`${file}.tagged.opus`).then(() => true, () => false), false);
  await fs.rm(tmp, { recursive: true, force: true });
});
