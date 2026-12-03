import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import { db } from './db.js';

const MUSIC_DIR = process.env.MUSIC_DIR || '/music';

async function walk(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.toLowerCase().endsWith('.mp3')) out.push(full);
  }
  return out;
}

export async function scanLibrary() {
  let files;
  try {
    files = await walk(MUSIC_DIR);
  } catch (err) {
    console.error('No se pudo leer la carpeta de música', MUSIC_DIR, err.message);
    return 0;
  }
  const upsert = db.prepare(`
    INSERT INTO tracks (path, title, artist, album, duration, lyrics)
    VALUES (@path, @title, @artist, @album, @duration, @lyrics)
    ON CONFLICT(path) DO UPDATE SET
      title = excluded.title, artist = excluded.artist, album = excluded.album,
      duration = excluded.duration, lyrics = excluded.lyrics
  `);

  let count = 0;
  for (const file of files) {
    try {
      const meta = await parseFile(file, { duration: true });
      upsert.run({
        path: file,
        title: meta.common.title || path.parse(file).name,
        artist: meta.common.artist || null,
        album: meta.common.album || null,
        duration: meta.format.duration || null,
        lyrics: meta.common.lyrics?.[0]?.text ?? null,
      });
      count++;
    } catch (err) {
      console.error('Error leyendo', file, err.message);
    }
  }

  // Borra de la base las canciones cuyo archivo ya no está en disco,
  // para que no queden entradas rotas en la biblioteca.
  const seen = new Set(files);
  const remove = db.prepare('DELETE FROM tracks WHERE id = ?');
  let removed = 0;
  for (const track of db.prepare('SELECT id, path FROM tracks').all()) {
    if (!seen.has(track.path)) {
      remove.run(track.id);
      removed++;
    }
  }
  if (removed > 0) console.info(`Biblioteca: ${removed} canciones eliminadas (archivo no encontrado)`);

  return count;
}
