import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  validateYouTubeUrl,
  validateSpotifyUrl,
  sanitizeName,
  findExistingDir,
  downloadYouTube,
  downloadSpotify,
  downloadFromUrl,
  detectTool,
  isDownloadBusy,
} from '../src/download.js';

const SPOTIFY_URL = 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b';
const YOUTUBE_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

test('validateYouTubeUrl acepta enlaces de YouTube (video, corto y Music)', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com/watch?v=dQw4w9WgXcQ',
    'http://youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/playlist?list=PL123456',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
  ]) {
    assert.equal(validateYouTubeUrl(url), true, url);
  }
});

test('validateYouTubeUrl rechaza otros dominios, esquemas y texto plano', () => {
  for (const url of [
    'https://www.google.com/watch?v=dQw4w9WgXcQ',
    'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.com/watch?v=x',
    'https://youtu.be.evil.com/x',
    'javascript:alert(1)',
    'ftp://www.youtube.com/watch?v=x',
    'esto no es una url',
    '',
    null,
    undefined,
    123,
  ]) {
    assert.equal(validateYouTubeUrl(url), false, String(url));
  }
});

test('sanitizeName quita caracteres peligrosos y recorta', () => {
  assert.equal(sanitizeName('Mi/Canción: "La *mejor*" <2026> | ?'), 'MiCanción La mejor 2026');
  assert.equal(sanitizeName('  espacios  '), 'espacios');
  assert.equal(sanitizeName('a/b\\c:d*e?f"g<h>i|j%k'), 'abcdefghijk');
  assert.equal(sanitizeName('con\x00control\x1f'), 'concontrol');
  assert.equal(sanitizeName('x'.repeat(150)).length, 100);
  assert.equal(sanitizeName(''), 'Sin título');
  assert.equal(sanitizeName('   '), 'Sin título');
  assert.equal(sanitizeName('///'), 'Sin título');
  assert.equal(sanitizeName(null), 'Sin título');
});

test('findExistingDir reutiliza la carpeta existente sin importar mayúsculas ni acentos', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  await fs.mkdir(path.join(tmp, 'Beyoncé'));
  await fs.mkdir(path.join(tmp, 'Los Tigres'));

  assert.equal(
    await findExistingDir(tmp, 'beyonce'),
    path.join(tmp, 'Beyoncé'),
  );
  assert.equal(
    await findExistingDir(tmp, 'BEYONCE'),
    path.join(tmp, 'Beyoncé'),
  );
  assert.equal(
    await findExistingDir(tmp, 'los tigres'),
    path.join(tmp, 'Los Tigres'),
  );
  // Sin coincidencia: devuelve la ruta nueva con el nombre dado.
  assert.equal(
    await findExistingDir(tmp, 'Artista Nuevo'),
    path.join(tmp, 'Artista Nuevo'),
  );
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadYouTube rechaza URL inválida sin tocar yt-dlp', async () => {
  let calls = 0;
  const run = async () => { calls += 1; return { stdout: '', stderr: '' }; };
  await assert.rejects(
    downloadYouTube('https://example.com/video', { run }),
    (err) => err.statusCode === 400 && /inválida/.test(err.message),
  );
  assert.equal(calls, 0);
  assert.equal(isDownloadBusy(), false);
});

test('downloadYouTube devuelve 503 claro si yt-dlp no está instalado', async () => {
  const missing = Object.assign(new Error('spawn yt-dlp ENOENT'), { code: 'ENOENT' });
  const run = async () => { throw missing; };
  await assert.rejects(
    downloadYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ', {
      run,
      musicDir: path.join(os.tmpdir(), 'musics-no-existe'),
      scan: async () => 0,
    }),
    (err) => err.statusCode === 503 && /yt-dlp\/ffmpeg no disponibles/.test(err.message),
  );
  assert.equal(isDownloadBusy(), false);
});

test('downloadYouTube rechaza una segunda descarga mientras hay una en curso (409)', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  let release;
  const started = new Promise((resolve) => { release = resolve; });
  const run = async (cmd, args) => {
    if (args.includes('--version') || args.includes('-version')) {
      return { stdout: 'ok', stderr: '' };
    }
    if (args.includes('--dump-json')) {
      return {
        stdout: JSON.stringify({ title: 'Canción', uploader: 'Artista', album: 'Álbum' }),
        stderr: '',
      };
    }
    if (args[0] === '-y') {
      // ffmpeg: etiquetado de metadatos, copia la entrada a la salida.
      const input = args[args.indexOf('-i') + 1];
      const output = args.at(-1);
      await fs.copyFile(input, output);
      return { stdout: '', stderr: '' };
    }
    // La descarga real: queda esperando hasta que el test la libere.
    await started;
    const outPath = args[args.indexOf('-o') + 1];
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(`${outPath}.opus`, '');
    return { stdout: '', stderr: '' };
  };

  const first = downloadYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ', {
    run,
    musicDir: tmp,
    scan: async () => 1,
  });
  // Esperar a que la primera descarga empiece (flag activo) antes de la segunda.
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(isDownloadBusy(), true);
  await assert.rejects(
    downloadYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { run, musicDir: tmp }),
    (err) => err.statusCode === 409 && /en curso/.test(err.message),
  );
  release();
  const result = await first;
  assert.equal(result.tracks, 1);
  assert.deepEqual(result.downloaded, ['Artista/Álbum/Canción.opus']);
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('validateSpotifyUrl acepta track, álbum y playlist de Spotify', () => {
  for (const url of [
    'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b',
    'https://open.spotify.com/album/4yP0hdKOZPNshxUOjY0cZj',
    'https://open.spotify.com/playlist/37i9dQZF1E8UXBoz02kGID',
    'https://spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b',
    'http://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b?si=abc123',
  ]) {
    assert.equal(validateSpotifyUrl(url), true, url);
  }
});

test('validateSpotifyUrl rechaza otros dominios, tipos y esquemas', () => {
  for (const url of [
    'https://open.spotify.com/artist/1Xyo4u8uXC1ZmMpatF05PJ',
    'https://open.spotify.com/user/alguien',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://spotify.com.evil.com/track/x',
    'https://notspotify.com/track/x',
    'spotify:track:0VjIjW4GlUZAMYd2vXMi3b',
    'ftp://open.spotify.com/track/x',
    'esto no es una url',
    '',
    null,
    undefined,
    123,
  ]) {
    assert.equal(validateSpotifyUrl(url), false, String(url));
  }
});

test('detectTool elige spotdl para Spotify y yt-dlp para YouTube', () => {
  assert.equal(detectTool(SPOTIFY_URL), 'spotdl');
  assert.equal(detectTool(YOUTUBE_URL), 'yt-dlp');
  assert.equal(detectTool('https://example.com/x'), null);
});

// Ejecutor falso que simula spotdl: `save` devuelve las canciones y
// `download` crea el .opus en el staging según la plantilla --output.
function fakeSpotdlRun(songs) {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args.includes('--version') || args.includes('-version')) {
      return { stdout: 'ok', stderr: '' };
    }
    if (args[0] === 'save') {
      return { stdout: JSON.stringify(songs), stderr: '' };
    }
    if (args[0] === '-y') {
      // ffmpeg: etiquetado de metadatos, copia la entrada a la salida.
      const input = args[args.indexOf('-i') + 1];
      const output = args.at(-1);
      await fs.copyFile(input, output);
      return { stdout: '', stderr: '' };
    }
    if (args[0] === 'download') {
      const song = songs.find((s) => s.url === args[1]);
      assert.ok(song, 'spotdl download con URL desconocida: ' + args[1]);
      const template = args[args.indexOf('--output') + 1];
      const outPath = template
        .replace('{artist}', song.artist)
        .replace('{album}', song.album)
        .replace('{title}', song.name);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, '');
      return { stdout: '', stderr: '' };
    }
    throw new Error('comando inesperado: ' + [cmd, ...args].join(' '));
  };
  return { run, calls };
}

// Ejecutor falso que simula yt-dlp para un solo video.
function fakeYtDlpRun() {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args.includes('--version') || args.includes('-version')) {
      return { stdout: 'ok', stderr: '' };
    }
    if (args.includes('--dump-json')) {
      return {
        stdout: JSON.stringify({ title: 'Canción', uploader: 'Artista', album: 'Álbum' }),
        stderr: '',
      };
    }
    if (args[0] === '-y') {
      // ffmpeg: etiquetado de metadatos, copia la entrada a la salida.
      const input = args[args.indexOf('-i') + 1];
      const output = args.at(-1);
      await fs.copyFile(input, output);
      return { stdout: '', stderr: '' };
    }
    const outPath = args[args.indexOf('-o') + 1];
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(`${outPath}.opus`, '');
    return { stdout: '', stderr: '' };
  };
  return { run, calls };
}

// Lee los metadatos como lo haría music-metadata sobre un archivo del
// staging: del path Artista/Álbum/Canción.opus.
async function fakeParseFile(file) {
  const parts = file.split(path.sep);
  return {
    common: {
      artist: parts.at(-3),
      album: parts.at(-2),
      title: path.basename(file, '.opus'),
    },
  };
}

function oneSpotifySong() {
  return [{
    name: 'Blinding Lights',
    artist: 'The Weeknd',
    album: 'After Hours',
    url: SPOTIFY_URL,
  }];
}

test('downloadFromUrl rechaza herramienta y URL no coincidentes (400)', async () => {
  let calls = 0;
  const run = async () => { calls += 1; return { stdout: '', stderr: '' }; };
  await assert.rejects(
    downloadFromUrl(SPOTIFY_URL, 'yt-dlp', { run }),
    (err) => err.statusCode === 400 && /YouTube/.test(err.message),
  );
  await assert.rejects(
    downloadFromUrl(YOUTUBE_URL, 'spotdl', { run }),
    (err) => err.statusCode === 400 && /Spotify/.test(err.message),
  );
  await assert.rejects(
    downloadFromUrl(SPOTIFY_URL, 'otra', { run }),
    (err) => err.statusCode === 400 && /herramienta inválida/.test(err.message),
  );
  await assert.rejects(
    downloadFromUrl('https://example.com/x', undefined, { run }),
    (err) => err.statusCode === 400 && /URL inválida/.test(err.message),
  );
  assert.equal(calls, 0);
  assert.equal(isDownloadBusy(), false);
});

test('downloadFromUrl con tool explícita usa esa herramienta', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run: spotdlRun, calls: spotdlCalls } = fakeSpotdlRun(oneSpotifySong());
  const spotify = await downloadFromUrl(SPOTIFY_URL, 'spotdl', {
    run: spotdlRun, musicDir: tmp, scan: async () => 1, parseFile: fakeParseFile,
  });
  assert.equal(spotdlCalls[0][0], 'spotdl');
  assert.equal(spotify.tool, 'spotdl');
  assert.deepEqual(spotify.downloaded, ['The Weeknd/After Hours/Blinding Lights.opus']);

  const { run: ytRun, calls: ytCalls } = fakeYtDlpRun();
  const youtube = await downloadFromUrl(YOUTUBE_URL, 'yt-dlp', {
    run: ytRun, musicDir: tmp, scan: async () => 2,
  });
  assert.equal(ytCalls[0][0], 'yt-dlp');
  assert.equal(youtube.tool, 'yt-dlp');
  assert.deepEqual(youtube.downloaded, ['Artista/Álbum/Canción.opus']);
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadFromUrl autodetecta la herramienta por el host', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run: spotdlRun, calls: spotdlCalls } = fakeSpotdlRun(oneSpotifySong());
  const spotify = await downloadFromUrl(SPOTIFY_URL, undefined, {
    run: spotdlRun, musicDir: tmp, scan: async () => 1, parseFile: fakeParseFile,
  });
  assert.equal(spotdlCalls[0][0], 'spotdl');
  assert.equal(spotify.tool, 'spotdl');

  const { run: ytRun, calls: ytCalls } = fakeYtDlpRun();
  const youtube = await downloadFromUrl(YOUTUBE_URL, undefined, {
    run: ytRun, musicDir: tmp, scan: async () => 2,
  });
  assert.equal(ytCalls[0][0], 'yt-dlp');
  assert.equal(youtube.tool, 'yt-dlp');
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadSpotify descarga con spotdl y ubica por metadatos', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run, calls } = fakeSpotdlRun(oneSpotifySong());
  const result = await downloadSpotify(SPOTIFY_URL, {
    run, musicDir: tmp, scan: async () => 1, parseFile: fakeParseFile,
  });
  assert.deepEqual(result, {
    downloaded: ['The Weeknd/After Hours/Blinding Lights.opus'],
    tracks: 1,
    tool: 'spotdl',
  });
  // El archivo quedó en la biblioteca, no en el staging.
  const stat = await fs.stat(path.join(tmp, 'The Weeknd', 'After Hours', 'Blinding Lights.opus'));
  assert.equal(stat.isFile(), true);
  // Se llamó a spotdl save y a spotdl download con Opus a 192k.
  assert.ok(calls.some((c) => c[0] === 'spotdl' && c[1] === 'save'));
  const dl = calls.find((c) => c[1] === 'download');
  assert.ok(dl.includes('--format') && dl.includes('opus'));
  assert.ok(dl.includes('--bitrate') && dl.includes('192k'));
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadSpotify descarga como máximo 20 canciones de una playlist', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const songs = Array.from({ length: 25 }, (_, i) => ({
    name: `Canción ${i + 1}`,
    artist: 'Artista',
    album: 'Álbum',
    url: `https://open.spotify.com/track/${String(i + 1).padStart(22, '0')}`,
  }));
  const { run, calls } = fakeSpotdlRun(songs);
  const result = await downloadSpotify('https://open.spotify.com/playlist/37i9dQZF1E8UXBoz02kGID', {
    run, musicDir: tmp, scan: async () => 20, parseFile: fakeParseFile,
  });
  assert.equal(calls.filter((c) => c[1] === 'download').length, 20);
  assert.equal(result.downloaded.length, 20);
  assert.equal(result.tracks, 20);
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadSpotify usa "Singles" cuando el archivo no tiene álbum', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run } = fakeSpotdlRun(oneSpotifySong());
  const result = await downloadSpotify(SPOTIFY_URL, {
    run,
    musicDir: tmp,
    scan: async () => 1,
    parseFile: async () => ({ common: { artist: 'Artista', title: 'Tema Suelto' } }),
  });
  assert.deepEqual(result.downloaded, ['Artista/Singles/Tema Suelto.opus']);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadSpotify usa las carpetas del staging si no hay metadatos legibles', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run } = fakeSpotdlRun(oneSpotifySong());
  const result = await downloadSpotify(SPOTIFY_URL, {
    run,
    musicDir: tmp,
    scan: async () => 1,
    parseFile: async () => { throw new Error('sin tags'); },
  });
  assert.deepEqual(result.downloaded, ['The Weeknd/After Hours/Blinding Lights.opus']);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadSpotify devuelve 503 claro si spotdl no está instalado', async () => {
  const missing = Object.assign(new Error('spawn spotdl ENOENT'), { code: 'ENOENT' });
  const run = async () => { throw missing; };
  await assert.rejects(
    downloadSpotify(SPOTIFY_URL, {
      run,
      musicDir: path.join(os.tmpdir(), 'musics-no-existe'),
      scan: async () => 0,
      parseFile: fakeParseFile,
    }),
    (err) => err.statusCode === 503 && /spotdl\/ffmpeg no disponibles/.test(err.message),
  );
  assert.equal(isDownloadBusy(), false);
});

test('downloadSpotify rechaza URL inválida sin tocar spotdl', async () => {
  let calls = 0;
  const run = async () => { calls += 1; return { stdout: '', stderr: '' }; };
  await assert.rejects(
    downloadSpotify(YOUTUBE_URL, { run }),
    (err) => err.statusCode === 400 && /Spotify inválida/.test(err.message),
  );
  assert.equal(calls, 0);
  assert.equal(isDownloadBusy(), false);
});

// ---- Enriquecimiento de metadatos (ver server/src/enrich.js) ----

// Respuesta simulada de MusicBrainz para "Amor Prohibido" de Selena.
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

function fakeMbFetch(data) {
  return async () => ({ ok: true, json: async () => data });
}

const noSleep = async () => {};

// Ejecutor falso que simula yt-dlp para un video sin metadatos reales:
// título "Artista - Título (Official Video)" y artista = canal.
function fakeYtDlpRunNoMeta() {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args.includes('--version') || args.includes('-version')) {
      return { stdout: 'ok', stderr: '' };
    }
    if (args.includes('--dump-json')) {
      return {
        stdout: JSON.stringify({
          title: 'Selena - Amor Prohibido (Official Video)',
          uploader: 'SelenaVEVO',
          channel: 'SelenaVEVO',
        }),
        stderr: '',
      };
    }
    if (args[0] === '-y') {
      const input = args[args.indexOf('-i') + 1];
      const output = args.at(-1);
      await fs.copyFile(input, output);
      return { stdout: '', stderr: '' };
    }
    const outPath = args[args.indexOf('-o') + 1];
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(`${outPath}.opus`, '');
    return { stdout: '', stderr: '' };
  };
  return { run, calls };
}

test('downloadYouTube enriquece metadatos y organiza en Artista/Álbum', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run } = fakeYtDlpRunNoMeta();
  let lyricsStarted = false;
  const result = await downloadYouTube(YOUTUBE_URL, {
    run,
    musicDir: tmp,
    scan: async () => 1,
    fetchImpl: fakeMbFetch(MB_SELENA),
    sleep: noSleep,
    startLyricsJob: () => { lyricsStarted = true; },
  });
  assert.deepEqual(result.downloaded, [
    'Selena/Dreaming Of You (30th AnniversaryRemastered 2025)/Amor Prohibido.opus',
  ]);
  assert.equal(result.tracks, 1);
  const stat = await fs.stat(path.join(
    tmp, 'Selena', 'Dreaming Of You (30th AnniversaryRemastered 2025)', 'Amor Prohibido.opus',
  ));
  assert.equal(stat.isFile(), true);
  // La canción nueva entra en el flujo de letras.
  assert.equal(lyricsStarted, true);
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadYouTube sigue funcionando si MusicBrainz falla', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const { run } = fakeYtDlpRunNoMeta();
  const failingFetch = async () => { throw new Error('sin red'); };
  const result = await downloadYouTube(YOUTUBE_URL, {
    run,
    musicDir: tmp,
    scan: async () => 1,
    fetchImpl: failingFetch,
    sleep: noSleep,
    startLyricsJob: () => {},
  });
  // Sin identificación: el artista parseado y la carpeta Singles.
  assert.deepEqual(result.downloaded, ['Selena/Singles/Amor Prohibido.opus']);
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});

test('downloadSpotify identifica por el nombre si el archivo no tiene metadatos', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'musics-download-'));
  const songs = [{
    name: 'Selena - Amor Prohibido',
    artist: '',
    album: '',
    url: SPOTIFY_URL,
  }];
  const { run } = fakeSpotdlRun(songs);
  const result = await downloadSpotify(SPOTIFY_URL, {
    run,
    musicDir: tmp,
    scan: async () => 1,
    parseFile: async () => { throw new Error('sin tags'); },
    fetchImpl: fakeMbFetch(MB_SELENA),
    sleep: noSleep,
    startLyricsJob: () => {},
  });
  assert.deepEqual(result.downloaded, [
    'Selena/Dreaming Of You (30th AnniversaryRemastered 2025)/Amor Prohibido.opus',
  ]);
  assert.equal(isDownloadBusy(), false);
  await fs.rm(tmp, { recursive: true, force: true });
});
