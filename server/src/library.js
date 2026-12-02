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
  const files = await walk(MUSIC_DIR);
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
  return count;
}
