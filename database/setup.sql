-- Run in the SQL Editor of your own Supabase project.
-- User sessions access the data through the authorized Netlify function only.
-- Note: Zero RLS policies are defined intentionally (default-deny for client roles; service_role accesses from server).
CREATE TABLE IF NOT EXISTS public.bunyan_dashboard (
  id integer PRIMARY KEY CHECK (id = 1),
  revision integer NOT NULL CHECK (revision >= 0),
  data text NOT NULL CHECK (octet_length(data) <= 1400000 AND jsonb_typeof(data::jsonb) = 'object')
);
ALTER TABLE public.bunyan_dashboard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bunyan_dashboard FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.bunyan_dashboard TO service_role;
