export const up = (pgm) => pgm.sql(`
  CREATE TABLE admin_password_change_requests (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    email VARCHAR(254) NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    password_fingerprint TEXT NOT NULL,
    new_password_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
  );
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatio_app') THEN
      GRANT SELECT, INSERT, UPDATE, DELETE ON admin_password_change_requests TO chatio_app;
    END IF;
  END $$;
`);

export const down = (pgm) => pgm.sql('DROP TABLE admin_password_change_requests');
