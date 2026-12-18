export const up = (pgm) => {
  pgm.sql(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatio_app') THEN
      GRANT SELECT, INSERT ON TABLE files TO chatio_app;
    END IF;
  END $$;`);
};

export const down = (pgm) => {
  pgm.sql(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatio_app') THEN
      REVOKE SELECT, INSERT ON TABLE files FROM chatio_app;
    END IF;
  END $$;`);
};
