import path from 'node:path';

// Formatos de audio que MusicS escanea y sirve por streaming, siempre
// directo (sin transcodificar): el servidor solo envía los bytes del
// archivo y el navegador lo reproduce, así el uso de CPU se mantiene bajo.
export const AUDIO_MIME_TYPES = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

export const SUPPORTED_AUDIO_EXTENSIONS = Object.keys(AUDIO_MIME_TYPES);

export function isSupportedAudioFile(filePath) {
  return SUPPORTED_AUDIO_EXTENSIONS.includes(
    path.extname(String(filePath || '')).toLowerCase(),
  );
}

export function mimeTypeForFile(filePath) {
  return (
    AUDIO_MIME_TYPES[path.extname(String(filePath || '')).toLowerCase()] ||
    'audio/mpeg'
  );
}
