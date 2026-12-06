BEGIN;

CREATE SCHEMA IF NOT EXISTS muse_web;
REVOKE ALL ON SCHEMA muse_web FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS muse_web.credentials (
  name text PRIMARY KEY,
  token_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS muse_web.records (
  kind text NOT NULL CHECK (kind IN ('subscription', 'todo', 'reminder')),
  id text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (kind, id)
);
ALTER TABLE muse_web.credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE muse_web.records ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.muse_web_records(
  p_token text, p_operation text, p_kind text, p_id text, p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_token IS NULL OR NOT EXISTS (
    SELECT 1 FROM muse_web.credentials
    WHERE name = 'sites' AND token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  ) THEN
    RAISE insufficient_privilege USING MESSAGE = 'Not authorized';
  END IF;

  CASE p_operation
    WHEN 'ping' THEN
      result := 'true'::jsonb;
    WHEN 'list' THEN
      SELECT coalesce(jsonb_agg(data ORDER BY id), '[]'::jsonb) INTO result
      FROM muse_web.records WHERE kind = p_kind;
    WHEN 'get' THEN
      SELECT data INTO result FROM muse_web.records WHERE kind = p_kind AND id = p_id;
    WHEN 'insert' THEN
      INSERT INTO muse_web.records (kind, id, data) VALUES (p_kind, p_id, p_data)
      RETURNING data INTO result;
    WHEN 'update' THEN
      UPDATE muse_web.records SET data = data || p_data WHERE kind = p_kind AND id = p_id
      RETURNING data INTO result;
    WHEN 'toggle' THEN
      UPDATE muse_web.records SET data = jsonb_set(data, '{done}', to_jsonb(NOT (data->>'done')::boolean))
      WHERE kind = 'todo' AND p_kind = 'todo' AND id = p_id RETURNING data INTO result;
    WHEN 'delete' THEN
      DELETE FROM muse_web.records WHERE kind = p_kind AND id = p_id;
      result := to_jsonb(FOUND);
    ELSE
      RAISE invalid_parameter_value USING MESSAGE = 'Unsupported operation';
  END CASE;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.muse_web_records(text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.muse_web_records(text, text, text, text, jsonb) TO anon;
NOTIFY pgrst, 'reload schema';
COMMIT;
