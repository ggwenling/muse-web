BEGIN;

CREATE TABLE IF NOT EXISTS muse_web.gmail_connection (
  slot smallint PRIMARY KEY DEFAULT 1 CHECK (slot = 1),
  id uuid UNIQUE NOT NULL,
  email text NOT NULL,
  sealed_refresh_token text NOT NULL
);

CREATE TABLE IF NOT EXISTS muse_web.gmail_dismissals (
  connection_id uuid NOT NULL REFERENCES muse_web.gmail_connection(id) ON DELETE CASCADE,
  suggestion_id text NOT NULL CHECK (suggestion_id ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (connection_id, suggestion_id)
);

ALTER TABLE muse_web.gmail_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE muse_web.gmail_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON muse_web.gmail_connection, muse_web.gmail_dismissals FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.muse_web_gmail(p_token text, p_operation text, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  result jsonb;
  requested_connection uuid;
BEGIN
  IF p_token IS NULL OR NOT EXISTS (
    SELECT 1 FROM muse_web.credentials
    WHERE name = 'sites' AND token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  ) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Not authorized';
  END IF;
  requested_connection := (p_data->>'connectionId')::uuid;

  CASE p_operation
    WHEN 'get' THEN
      SELECT jsonb_build_object('id', id, 'email', email, 'sealedRefreshToken', sealed_refresh_token)
      INTO result FROM muse_web.gmail_connection WHERE slot = 1;
    WHEN 'connect' THEN
      INSERT INTO muse_web.gmail_connection (id, email, sealed_refresh_token)
      VALUES (requested_connection, p_data->>'email', p_data->>'sealedRefreshToken')
      ON CONFLICT (slot) DO NOTHING;
      result := to_jsonb(FOUND);
    WHEN 'dismissed' THEN
      SELECT coalesce((SELECT jsonb_agg(suggestion_id) FROM muse_web.gmail_dismissals AS dismissal
        WHERE dismissal.connection_id = gmail.id), '[]'::jsonb)
      INTO result FROM muse_web.gmail_connection AS gmail WHERE gmail.id = requested_connection;
    WHEN 'dismiss' THEN
      PERFORM 1 FROM muse_web.gmail_connection WHERE id = requested_connection FOR KEY SHARE;
      IF NOT FOUND THEN RETURN 'false'::jsonb; END IF;
      INSERT INTO muse_web.gmail_dismissals (connection_id, suggestion_id)
      VALUES (requested_connection, p_data->>'suggestionId') ON CONFLICT DO NOTHING;
      result := 'true'::jsonb;
    WHEN 'disconnect' THEN
      DELETE FROM muse_web.gmail_connection WHERE id = requested_connection;
      result := to_jsonb(FOUND);
    ELSE
      RAISE invalid_parameter_value USING MESSAGE = 'Unsupported operation';
  END CASE;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.muse_web_gmail(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.muse_web_gmail(text, text, jsonb) TO anon;
NOTIFY pgrst, 'reload schema';
COMMIT;
