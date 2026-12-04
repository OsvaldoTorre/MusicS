// Trabajo de descarga en segundo plano (en memoria, como el trabajo de
// letras de lyrics.js y las salas de karaoke): el POST
// /api/admin/download responde 202 de inmediato y la descarga corre
// detrás; el estado se consulta por polling en
// GET /api/admin/download/status (panel admin) y en
// GET /api/downloads/status (la app, para refrescar la biblioteca
// cuando una descarga termina).
//
// Una sola descarga a la vez: el candado vive acá y se libera en
// `finally`, así que ni un fallo de la descarga, ni un cliente que se
// desconecta, ni un proceso hijo que muere lo dejan tomado. El estado
// muestra qué descarga está en curso y desde cuándo, para que el 409
// "ya hay una descarga en curso" tenga sentido.
//
// Los trabajos de este módulo no tocan la base: el estado vive solo en
// memoria y se pierde si el servidor reinicia (igual que el trabajo de
// letras). Las solicitudes de descarga guardan su propio estado en la
// base (ver server/src/requests.js).

function fail(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

let seq = 0;
let busy = false;
let current = null; // último trabajo: en curso o el último terminado

export function isDownloadBusy() {
  return busy;
}

// Lo que se devuelve al cliente: una copia plana, sin nada interno.
// Sin ningún trabajo previo, el estado es 'idle'.
export function getDownloadJobStatus() {
  if (!current) {
    return {
      status: 'idle',
      id: null,
      kind: null,
      label: null,
      tool: null,
      requestId: null,
      startedAt: null,
      finishedAt: null,
      total: 0,
      done: 0,
      current: null,
      downloaded: [],
      tracks: null,
      error: null,
    };
  }
  return {
    id: current.id,
    kind: current.kind,
    label: current.label,
    tool: current.tool,
    requestId: current.requestId,
    status: current.status,
    startedAt: current.startedAt,
    finishedAt: current.finishedAt,
    total: current.total,
    done: current.done,
    current: current.current,
    downloaded: [...current.downloaded],
    tracks: current.tracks,
    error: current.error,
  };
}

// Arranca un trabajo en segundo plano y devuelve { job, done } de
// inmediato: `job` es el estado inicial y `done` es una promesa que se
// resuelve con el estado final cuando la descarga termina (o falla).
// 409 si ya hay una descarga en curso (el error trae el trabajo en
// curso en `err.job`).
//
// `execute` recibe { onProgress } y devuelve { downloaded, tracks }:
// - onProgress({ total, done, current, downloaded }) actualiza el
//   avance que ve el polling (nunca rompe la descarga si falla).
// - Si la descarga termina sin guardar ninguna canción, el trabajo
//   queda 'failed' con un mensaje claro, en vez de un "listo" vacío:
//   es lo que pasaba con spotdl cuando fallaba en silencio.
// - Si `execute` lanza, el trabajo queda 'failed' con el mensaje real
//   del error (no un 504 genérico).
export function startDownloadJob({ kind, label, tool, requestId, execute }) {
  if (busy) {
    const running = getDownloadJobStatus();
    const since = running.startedAt
      ? new Date(running.startedAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
      : '';
    const err = fail(
      409,
      `ya hay una descarga en curso: ${running.label || 'descarga'}${since ? ` (desde las ${since})` : ''}`,
    );
    err.job = running;
    throw err;
  }
  if (typeof execute !== 'function') throw fail(400, 'falta el ejecutor de la descarga');

  busy = true;
  const job = {
    id: ++seq,
    kind,
    label,
    tool: tool || null,
    requestId: requestId ?? null,
    status: 'running',
    startedAt: Date.now(),
    finishedAt: null,
    total: 0,
    done: 0,
    current: null,
    downloaded: [],
    tracks: null,
    error: null,
  };
  current = job;

  const done = (async () => {
    try {
      const result = await execute({
        onProgress: (p) => {
          if (!p || typeof p !== 'object') return;
          if (Number.isInteger(p.total)) job.total = p.total;
          if (Number.isInteger(p.done)) job.done = p.done;
          if (typeof p.current === 'string' || p.current === null) job.current = p.current;
          if (typeof p.downloaded === 'string') job.downloaded.push(p.downloaded);
        },
      });
      if (Array.isArray(result?.downloaded) && result.downloaded.length === 0) {
        throw fail(502, 'la descarga terminó pero no se guardó ninguna canción');
      }
      if (Array.isArray(result?.downloaded)) job.downloaded = [...result.downloaded];
      if (typeof result?.tracks === 'number') job.tracks = result.tracks;
      job.status = 'done';
    } catch (err) {
      job.status = 'failed';
      job.error = String((err && err.message) || err || 'la descarga falló').slice(0, 500);
    } finally {
      // El candado se libera siempre, falle o no la descarga.
      busy = false;
      job.finishedAt = Date.now();
    }
    return getDownloadJobStatus();
  })();
  // El trabajo registra sus propios fallos: nunca dejar una promesa
  // rechazada sin manejar.
  done.catch(() => {});
  return { job: getDownloadJobStatus(), done };
}

// Restablece el estado en memoria. Solo para tests: en producción el
// estado se conserva para que el admin y la app puedan ver el último
// trabajo terminado. Si hay un trabajo en curso, no hace nada.
export function resetDownloadJobState() {
  if (busy) return getDownloadJobStatus();
  current = null;
  return getDownloadJobStatus();
}
