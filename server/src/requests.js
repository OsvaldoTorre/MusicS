// Solicitudes de descarga: un usuario pide una canción que no está en
// la biblioteca ("Artista - Título") y el administrador la aprueba o la
// rechaza. Solo al aprobarse se descarga algo: la descarga corre en
// segundo plano (sin bloquear la respuesta) y al terminar la biblioteca
// se escanea sola, así la canción aparece en la app.
//
// Estados: 'pending' (esperando al admin) -> 'approved' (descargando)
// -> 'done' (lista) o 'failed' (falló, con el error guardado);
// 'pending' -> 'rejected' (el admin la rechazó, no se descarga nada).
//
// La búsqueda es por texto, no por URL: yt-dlp busca con
// `ytsearch1:<query>` y spotdl recibe el texto directo (lo busca en
// Spotify). Ver downloadByQuery en download.js.
//
// Las funciones aceptan `deps.db` (por defecto, la base de
// server/src/db.js) y `deps.download` (por defecto, downloadByQuery):
// así se prueban sin descargas reales, con un ejecutor falso inyectado.
//
// La descarga de una solicitud aprobada corre como trabajo en segundo
// plano (ver server/src/jobs.js): si ya hay una descarga en curso, la
// aprobación da 409 y la solicitud sigue 'pending' (no se pierde: el
// admin la puede aprobar de nuevo cuando la otra termine).

import { db as defaultDb } from './db.js';
import { downloadByQuery } from './download.js';
import { isDownloadBusy, getDownloadJobStatus, startDownloadJob } from './jobs.js';

export const REQUEST_TOOLS = ['yt-dlp', 'spotdl'];
export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'done', 'failed'];
export const MAX_QUERY_LENGTH = 200;

function fail(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function useDb(deps) {
  return (deps && deps.db) || defaultDb;
}

// Lo que se devuelve al cliente: la fila tal cual, sin nada interno.
export function toPublicRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    username: row.username,
    query: row.query,
    tool: row.tool,
    status: row.status,
    created_at: row.created_at,
    decided_at: row.decided_at ?? null,
    error: row.error ?? null,
  };
}

// Valida una solicitud nueva. Devuelve el mensaje de error o null.
export function validateDownloadRequest({ query, tool }) {
  const q = typeof query === 'string' ? query.trim() : '';
  if (!q) return 'escribí qué canción buscar (por ejemplo, "Artista - Título")';
  if (q.length > MAX_QUERY_LENGTH) {
    return 'la búsqueda no puede tener más de 200 caracteres';
  }
  if (tool !== undefined && tool !== null && !REQUEST_TOOLS.includes(tool)) {
    return "tool debe ser 'yt-dlp' o 'spotdl'";
  }
  return null;
}

// Crea una solicitud 'pending'. No descarga nada: eso solo pasa al
// aprobarla (ver approveAndExecuteDownloadRequest).
export function createDownloadRequest({ userId, username, query, tool }, deps = {}) {
  const error = validateDownloadRequest({ query, tool });
  if (error) throw fail(400, error);
  const db = useDb(deps);
  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO download_requests (user_id, username, query, tool, status, created_at)
    VALUES (?, ?, ?, ?, 'pending', ?)
  `).run(userId, username, query.trim(), tool || 'yt-dlp', now);
  return toPublicRequest(getDownloadRequest(info.lastInsertRowid, deps));
}

export function getDownloadRequest(id, deps = {}) {
  const db = useDb(deps);
  const row = db.prepare('SELECT * FROM download_requests WHERE id = ?').get(Number(id));
  return toPublicRequest(row);
}

// Las solicitudes del usuario, más recientes primero.
export function listUserDownloadRequests(userId, deps = {}) {
  const db = useDb(deps);
  return db.prepare(`
    SELECT * FROM download_requests WHERE user_id = ? ORDER BY created_at DESC, id DESC
  `).all(userId).map(toPublicRequest);
}

// Todas las solicitudes, pendientes primero (las que esperan decisión),
// luego las más recientes.
export function listAllDownloadRequests(deps = {}) {
  const db = useDb(deps);
  return db.prepare(`
    SELECT * FROM download_requests
    ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC, id DESC
  `).all().map(toPublicRequest);
}

// Marca una solicitud pendiente como aprobada. No descarga: la descarga
// la arranca approveAndExecuteDownloadRequest (o el flujo del admin).
// 404 si no existe, 409 si ya fue decidida.
export function approveDownloadRequest(id, deps = {}) {
  const db = useDb(deps);
  const row = getDownloadRequest(id, deps);
  if (!row) throw fail(404, 'la solicitud no existe');
  if (row.status !== 'pending') {
    throw fail(409, 'la solicitud ya fue decidida (está ' + row.status + ')');
  }
  db.prepare(`
    UPDATE download_requests SET status = 'approved', decided_at = ? WHERE id = ?
  `).run(Date.now(), row.id);
  return getDownloadRequest(row.id, deps);
}

// Marca una solicitud pendiente como rechazada. No se descarga nada.
// 404 si no existe, 409 si ya fue decidida.
export function rejectDownloadRequest(id, deps = {}) {
  const db = useDb(deps);
  const row = getDownloadRequest(id, deps);
  if (!row) throw fail(404, 'la solicitud no existe');
  if (row.status !== 'pending') {
    throw fail(409, 'la solicitud ya fue decidida (está ' + row.status + ')');
  }
  db.prepare(`
    UPDATE download_requests SET status = 'rejected', decided_at = ? WHERE id = ?
  `).run(Date.now(), row.id);
  return getDownloadRequest(row.id, deps);
}

// Ejecuta la descarga de una solicitud (normalmente ya aprobada) y
// actualiza su estado: 'done' al terminar, 'failed' con el error si
// algo falla. La descarga en sí (downloadByQuery por defecto) ya
// escanea la biblioteca al terminar, así la canción aparece en la app.
// No lanza si la descarga falla: el fallo queda registrado en la base
// y se devuelve la solicitud actualizada. 404 si no existe.
// Devuelve { request, downloaded, tracks }: la solicitud actualizada y
// lo que se guardó (para el trabajo en segundo plano, ver jobs.js).
export async function executeDownloadRequest(id, deps = {}) {
  const db = useDb(deps);
  const row = getDownloadRequest(id, deps);
  if (!row) throw fail(404, 'la solicitud no existe');
  const download = (deps && deps.download) || downloadByQuery;
  let downloaded = [];
  let tracks = null;
  try {
    const result = await download(row.query, row.tool, (deps && deps.downloadDeps) || {});
    downloaded = Array.isArray(result?.downloaded) ? result.downloaded : [];
    tracks = typeof result?.tracks === 'number' ? result.tracks : null;
    // Si la descarga "terminó" sin guardar ninguna canción (lo que le
    // pasó a spotdl en el servidor: falló en silencio), la solicitud
    // queda como fallida con un mensaje claro, no como lista vacía.
    if (downloaded.length === 0) {
      throw new Error('la descarga terminó pero no se guardó ninguna canción');
    }
    db.prepare(`
      UPDATE download_requests SET status = 'done', error = NULL WHERE id = ?
    `).run(row.id);
  } catch (err) {
    db.prepare(`
      UPDATE download_requests SET status = 'failed', error = ? WHERE id = ?
    `).run(String(err && err.message ? err.message : err).slice(0, 500), row.id);
  }
  return { request: getDownloadRequest(row.id, deps), downloaded, tracks };
}

// Aprueba una solicitud pendiente y arranca su descarga como trabajo
// en segundo plano, sin esperar a que termine. Devuelve { request, job,
// done }: la solicitud aprobada, el trabajo arrancado y una promesa que
// se resuelve con el estado final del trabajo cuando la descarga
// termina. 404 si no existe, 409 si ya fue decidida. Si ya hay una
// descarga en curso, da 409 y la solicitud SIGUE 'pending' (no se
// pierde ni se marca como fallida: el admin la puede aprobar de nuevo).
export function approveAndExecuteDownloadRequest(id, deps = {}) {
  if (isDownloadBusy()) {
    // La solicitud sigue 'pending': no se pierde ni se marca como
    // fallida, el admin la puede aprobar de nuevo cuando termine la
    // descarga en curso.
    const running = getDownloadJobStatus();
    throw fail(
      409,
      `ya hay una descarga en curso: ${running.label || 'descarga'}; probá de nuevo cuando termine`,
    );
  }
  const request = approveDownloadRequest(id, deps);
  const { job, done } = startDownloadJob({
    kind: 'request',
    label: request.query,
    tool: request.tool,
    requestId: request.id,
    execute: async ({ onProgress }) => {
      const { request: updated, downloaded, tracks } = await executeDownloadRequest(id, {
        ...deps,
        downloadDeps: { ...(deps.downloadDeps || {}), onProgress },
      });
      if (updated.status === 'failed') {
        throw new Error(updated.error || 'la descarga falló');
      }
      return { downloaded, tracks };
    },
  });
  return { request, job, done };
}
