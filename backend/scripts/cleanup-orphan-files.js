import { readdir, stat } from 'node:fs/promises';
import { pool } from '../src/db/pool.js';
import { storageRoot, storagePath, isStorageKey, unlinkAttachment } from '../src/services/fileStorage.js';

// Dry-run by default. Run against the correct database/storage pair with uploads stopped.
const apply = process.argv.includes('--apply');
try {
  const entries = await readdir(storageRoot(), { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isFile() || !isStorageKey(entry.name)) continue;
    const info = await stat(storagePath(entry.name));
    if (Date.now() - info.mtimeMs < 24 * 60 * 60 * 1000) continue;
    const { rows } = await pool.query('SELECT 1 FROM files WHERE storage_key = $1', [entry.name]);
    if (rows.length) continue;
    if (apply) await unlinkAttachment(entry.name);
    console.log(apply ? 'Removed orphan:' : 'Would remove orphan:', entry.name);
  }
} finally {
  await pool.end();
}
