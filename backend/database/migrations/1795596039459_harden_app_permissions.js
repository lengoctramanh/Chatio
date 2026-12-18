// GAP10: restrict the runtime role without changing or deleting existing data.
// Run migrations as the database owner, never as chatio_app.
export const up = (pgm) => pgm.sql(`
  DO $$
  DECLARE
    tbl record;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatio_app') THEN
      IF current_database() = 'chatio_test' THEN
        RAISE NOTICE 'chatio_app absent in isolated test database';
        RETURN;
      END IF;
      RAISE EXCEPTION 'Create the restricted chatio_app role before migration';
    END IF;

    IF EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = 'chatio_app'
        AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    ) OR EXISTS (
      SELECT 1 FROM pg_auth_members WHERE member = 'chatio_app'::regrole
    ) OR EXISTS (
      SELECT 1 FROM pg_database WHERE datname = current_database()
        AND datdba = 'chatio_app'::regrole
    ) OR EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relowner='chatio_app'::regrole
    ) OR EXISTS (
      SELECT 1 FROM pg_namespace WHERE nspname='public'
        AND nspowner='chatio_app'::regrole
    ) THEN
      RAISE EXCEPTION 'chatio_app must not own database objects or have privileged roles';
    END IF;

    EXECUTE format('REVOKE CREATE ON DATABASE %I FROM chatio_app, PUBLIC', current_database());
    REVOKE CREATE ON SCHEMA public FROM chatio_app, PUBLIC;
    GRANT USAGE ON SCHEMA public TO chatio_app;
    REVOKE ALL PRIVILEGES ON TABLE public.users, public.sessions, public.conversations, public.conversation_members, public.messages, public.files, public.direct_conversation_pairs, public.audit_logs, public.email_verification_tokens, public.password_reset_tokens, public.admin_recovery_codes, public.admin_password_change_requests
      FROM chatio_app, PUBLIC;

    -- Table-level revokes do not remove existing column-level grants.
    FOR tbl IN
      SELECT table_name, string_agg(quote_ident(column_name), ', ') AS columns
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name IN ('users', 'sessions', 'conversations', 'conversation_members', 'messages', 'files', 'direct_conversation_pairs', 'audit_logs', 'email_verification_tokens', 'password_reset_tokens', 'admin_recovery_codes', 'admin_password_change_requests')
      GROUP BY table_name
    LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM chatio_app, PUBLIC',
        tbl.columns, tbl.table_name);
    END LOOP;

    GRANT SELECT, INSERT ON TABLE public.users, public.sessions, public.conversations, public.conversation_members, public.messages, public.files, public.direct_conversation_pairs, public.audit_logs, public.email_verification_tokens, public.password_reset_tokens, public.admin_recovery_codes, public.admin_password_change_requests
      TO chatio_app;
    GRANT UPDATE (password_hash, must_change_password, updated_at, email, email_verified_at, status) ON TABLE public.users TO chatio_app;
    GRANT UPDATE (last_activity_at, revoked_at) ON TABLE public.sessions TO chatio_app;
    GRANT UPDATE (name, status) ON TABLE public.conversations TO chatio_app;
    GRANT UPDATE (left_at) ON TABLE public.conversation_members TO chatio_app;
    GRANT UPDATE (used_at) ON TABLE public.email_verification_tokens TO chatio_app;
    GRANT UPDATE (used_at) ON TABLE public.password_reset_tokens TO chatio_app;
    GRANT UPDATE (used_at) ON TABLE public.admin_recovery_codes TO chatio_app;
    GRANT UPDATE (session_id, email, token_hash, password_fingerprint, new_password_hash, expires_at) ON TABLE public.admin_password_change_requests TO chatio_app;
    GRANT DELETE ON TABLE public.admin_password_change_requests TO chatio_app;

    REVOKE ALL PRIVILEGES ON SEQUENCE public.audit_logs_id_seq FROM chatio_app, PUBLIC;
    GRANT USAGE, SELECT ON SEQUENCE public.audit_logs_id_seq TO chatio_app;
  END $$;
`);

// Do not silently restore broader privileges via rollback.
export const down = () => {
  throw new Error('GAP10 is forward-only; use a reviewed corrective migration');
};
