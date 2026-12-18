import { pool } from '../src/db/pool.js';
import { checkPermissions } from '../src/db/checkPermissions.js';

try {
  const { rows: [identity] } = await pool.query('SELECT current_user AS role, current_database() AS db');
  if (identity.role !== 'chatio_app') throw new Error('Run this check as chatio_app (inside the backend container)');
  const violations = await checkPermissions(pool, identity.role);
  if (violations.length) throw new Error(violations.join('\n'));
  console.log(`PASS: ${identity.role} on ${identity.db}; expected least-privilege grants verified.`);
} catch (error) {
  console.error('FAIL:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
