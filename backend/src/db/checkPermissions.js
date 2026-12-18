const updateColumns = {"users": ["password_hash", "must_change_password", "updated_at", "email", "email_verified_at", "status"], "sessions": ["last_activity_at", "revoked_at"], "conversations": ["name", "status"], "conversation_members": ["left_at"], "email_verification_tokens": ["used_at"], "password_reset_tokens": ["used_at"], "admin_recovery_codes": ["used_at"], "admin_password_change_requests": ["session_id", "email", "token_hash", "password_fingerprint", "new_password_hash", "expires_at"]};

const tables = ["users", "sessions", "conversations", "conversation_members", "messages", "files", "direct_conversation_pairs", "audit_logs", "email_verification_tokens", "password_reset_tokens", "admin_recovery_codes", "admin_password_change_requests"];

export async function checkPermissions(db, role = 'chatio_app') {
  const violations = [];
  const { rows: [roleInfo] } = await db.query(
    `SELECT rolname, rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls AS privileged,
      EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid) AS membership,
      has_schema_privilege(r.oid, 'public', 'CREATE') AS schema_create,
      has_database_privilege(r.oid, current_database(), 'CREATE') AS database_create,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relowner = r.oid) AS owns_objects
      FROM pg_roles r WHERE rolname = $1`, [role]
  );
  if (!roleInfo) return [`Missing role: ${role}`];
  for (const key of ['privileged', 'membership', 'schema_create', 'database_create', 'owns_objects']) {
    if (roleInfo[key]) violations.push(`Unexpected role permission: ${key}`);
  }
  for (const table of tables) {
    const { rows: [p] } = await db.query(
      `SELECT has_table_privilege($1, $2, 'SELECT') AS can_select,
         has_table_privilege($1, $2, 'INSERT') AS can_insert,
         has_table_privilege($1, $2, 'DELETE') AS can_delete,
         has_table_privilege($1, $2, 'TRUNCATE') AS can_truncate,
         has_table_privilege($1, $2, 'TRIGGER') AS can_trigger,
         has_any_column_privilege($1, $2, 'REFERENCES') AS can_reference`,
      [role, `public.${table}`]
    );
    if (!p.can_select || !p.can_insert) violations.push(`${table}: missing SELECT/INSERT`);
    if (p.can_delete !== (table === 'admin_password_change_requests')) violations.push(`${table}: wrong DELETE permission`);
    if (p.can_truncate || p.can_trigger || p.can_reference) violations.push(`${table}: unexpected TRUNCATE/TRIGGER/REFERENCES`);
    const { rows } = await db.query(
      `SELECT attname, has_column_privilege($1, $2, attname, 'UPDATE') AS can_update
         FROM pg_attribute WHERE attrelid = $2::regclass AND attnum > 0 AND NOT attisdropped`,
      [role, `public.${table}`]
    );
    for (const { attname, can_update } of rows) {
      if (can_update !== Boolean(updateColumns[table]?.includes(attname))) {
        violations.push(`${table}.${attname}: wrong UPDATE permission`);
      }
    }
  }
  const { rows: [sequence] } = await db.query(
    `SELECT has_sequence_privilege($1, 'public.audit_logs_id_seq', 'USAGE') AS usage,
       has_sequence_privilege($1, 'public.audit_logs_id_seq', 'UPDATE') AS can_update`, [role]
  );
  if (!sequence.usage || sequence.can_update) violations.push('audit sequence: wrong permissions');
  return violations;
}
