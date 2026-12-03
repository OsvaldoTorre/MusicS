import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  isSupportedAudioFile,
  mimeTypeForFile,
  SUPPORTED_AUDIO_EXTENSIONS,
} from '../src/formats.js';

test('MIME correcto por extensión (streaming directo, sin transcodificar)', () => {
  assert.equal(mimeTypeForFile('cancion.mp3'), 'audio/mpeg');
  assert.equal(mimeTypeForFile('cancion.flac'), 'audio/flac');
  assert.equal(mimeTypeForFile('cancion.opus'), 'audio/ogg');
  assert.equal(mimeTypeForFile('cancion.ogg'), 'audio/ogg');
  assert.equal(mimeTypeForFile('cancion.m4a'), 'audio/mp4');
  assert.equal(mimeTypeForFile('cancion.aac'), 'audio/aac');
  // Mayúsculas y extensión desconocida: no se rompe, cae a audio/mpeg.
  assert.equal(mimeTypeForFile('cancion.FLAC'), 'audio/flac');
  assert.equal(mimeTypeForFile('cancion.xyz'), 'audio/mpeg');
});

test('formatos soportados: MP3, FLAC, Opus, OGG, M4A y AAC', () => {
  assert.deepEqual(
    [...SUPPORTED_AUDIO_EXTENSIONS].sort(),
    ['.aac', '.flac', '.m4a', '.mp3', '.ogg', '.opus'],
  );
  for (const ext of ['.mp3', '.flac', '.opus', '.ogg', '.m4a', '.aac']) {
    assert.equal(isSupportedAudioFile(`cancion${ext}`), true);
    assert.equal(isSupportedAudioFile(`cancion${ext.toUpperCase()}`), true);
  }
  // Otros archivos se siguen ignorando en el escaneo.
  for (const name of ['cancion.wav', 'cancion.txt', 'cover.jpg', 'cancion.mp4', 'cancion']) {
    assert.equal(isSupportedAudioFile(name), false);
  }
});

test('el escaneo reconoce los nuevos formatos (también en subcarpetas) e ignora el resto', async () => {
  // DATA_DIR temporal: importar library.js abre la base en ese directorio.
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-formatos-'));
  process.env.DATA_DIR = path.join(tmp, 'data');
  const musicDir = path.join(tmp, 'music');
  await fs.mkdir(path.join(musicDir, 'sub'), { recursive: true });
  const wanted = [
    'cancion.mp3',
    'cancion.flac',
    'album.opus',
    'track.ogg',
    'audio.m4a',
    'voz.aac',
    path.join('sub', 'anidada.flac'),
  ];
  for (const name of wanted) await fs.writeFile(path.join(musicDir, name), '');
  for (const name of ['ignorado.wav', 'notas.txt', 'cover.jpg', 'video.mp4']) {
    await fs.writeFile(path.join(musicDir, name), '');
  }

  const { collectAudioFiles } = await import('../src/library.js');
  const found = (await collectAudioFiles(musicDir)).sort();
  assert.deepEqual(found, wanted.map((n) => path.join(musicDir, n)).sort());
});
