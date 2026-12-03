// Respaldo consistente de la base de datos (data/app.db).
// Usa VACUUM INTO, que crea una copia válida incluso con la app corriendo.
// Uso: node server/backup.mjs [ruta-de-salida]  (o ./scripts/backup.sh)
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = process.env.DATA_DIR || path.resolve('data');
const dbPath = path.join(dataDir, 'app.db');
const outDir = process.env.BACKUP_DIR || path.resolve('backups');
const out = process.argv[2]
  || path.join(outDir, `app-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.db`);

if (!fs.existsSync(dbPath)) {
  console.error(`No existe la base de datos: ${dbPath}`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
const db = new Database(dbPath, { readonly: true });
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
db.close();
console.log(`Respaldo guardado en ${out}`);
