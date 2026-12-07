BEGIN;

CREATE TABLE IF NOT EXISTS muse_web.ledger_categories (
  id text PRIMARY KEY,
  data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS muse_web.ledger_entries (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  category_id text GENERATED ALWAYS AS (data->>'categoryId') STORED NOT NULL REFERENCES muse_web.ledger_categories(id)
);

CREATE INDEX IF NOT EXISTS ledger_entries_date_idx ON muse_web.ledger_entries (
  (data->>'date') COLLATE "C" DESC, (data->>'createdAt') COLLATE "C" DESC, id COLLATE "C" DESC
);
CREATE INDEX IF NOT EXISTS ledger_expenses_date_idx ON muse_web.ledger_entries (
  (data->>'date') COLLATE "C" DESC, (data->>'createdAt') COLLATE "C" DESC, id COLLATE "C" DESC
) WHERE data->>'type' = 'expense';

ALTER TABLE muse_web.ledger_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE muse_web.ledger_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON muse_web.ledger_categories, muse_web.ledger_entries FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.muse_web_ledger(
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

  IF p_kind = 'ledger-entry' THEN
    CASE p_operation
      WHEN 'list' THEN
        SELECT coalesce(jsonb_agg(data ORDER BY
          (data->>'date') COLLATE "C" DESC, (data->>'createdAt') COLLATE "C" DESC, id COLLATE "C" DESC
        ), '[]'::jsonb) INTO result
        FROM muse_web.ledger_entries
        WHERE (data->>'date') COLLATE "C" BETWEEN
          coalesce((p_data->>'month') || '-01', '0001-01-01') AND coalesce((p_data->>'month') || '-31', '9999-12-31');
      WHEN 'get' THEN
        SELECT data INTO result FROM muse_web.ledger_entries WHERE id = p_id;
      WHEN 'insert' THEN
        INSERT INTO muse_web.ledger_entries (id, data) VALUES (p_id, p_data || jsonb_build_object('id', p_id))
        RETURNING data INTO result;
      WHEN 'update' THEN
        UPDATE muse_web.ledger_entries SET data = p_data || jsonb_build_object('id', p_id) WHERE id = p_id
        RETURNING data INTO result;
      WHEN 'delete' THEN
        DELETE FROM muse_web.ledger_entries WHERE id = p_id;
        result := to_jsonb(FOUND);
      WHEN 'latest-expense' THEN
        SELECT data INTO result FROM muse_web.ledger_entries WHERE data->>'type' = 'expense'
        ORDER BY (data->>'date') COLLATE "C" DESC, (data->>'createdAt') COLLATE "C" DESC, id COLLATE "C" DESC LIMIT 1;
      ELSE
        RAISE invalid_parameter_value USING MESSAGE = 'Unsupported operation';
    END CASE;
  ELSIF p_kind = 'ledger-category' THEN
    CASE p_operation
      WHEN 'list' THEN
        SELECT coalesce(jsonb_agg(data ORDER BY id), '[]'::jsonb) INTO result FROM muse_web.ledger_categories;
      WHEN 'get' THEN
        SELECT data INTO result FROM muse_web.ledger_categories WHERE id = p_id;
      WHEN 'insert' THEN
        INSERT INTO muse_web.ledger_categories (id, data) VALUES (p_id, p_data || jsonb_build_object('id', p_id))
        RETURNING data INTO result;
      WHEN 'update' THEN
        UPDATE muse_web.ledger_categories SET data = data || (p_data - 'id') WHERE id = p_id RETURNING data INTO result;
      ELSE
        RAISE invalid_parameter_value USING MESSAGE = 'Unsupported operation';
    END CASE;
  ELSE
    RAISE invalid_parameter_value USING MESSAGE = 'Unsupported kind';
  END IF;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.muse_web_ledger(text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.muse_web_ledger(text, text, text, text, jsonb) TO anon;
NOTIFY pgrst, 'reload schema';
COMMIT;
