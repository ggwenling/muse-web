BEGIN;

CREATE TABLE IF NOT EXISTS muse_web.goals (
  id text PRIMARY KEY,
  title text NOT NULL,
  due_date date
);

CREATE TABLE IF NOT EXISTS muse_web.milestones (
  id text PRIMARY KEY,
  goal_id text NOT NULL REFERENCES muse_web.goals(id) ON DELETE CASCADE,
  title text NOT NULL,
  due_date date,
  progress integer NOT NULL CHECK (progress BETWEEN 0 AND 100)
);

CREATE INDEX IF NOT EXISTS milestones_goal_due_idx ON muse_web.milestones (goal_id, due_date, id COLLATE "C");

ALTER TABLE muse_web.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE muse_web.milestones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON muse_web.goals, muse_web.milestones FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.muse_web_goals(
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

  IF p_kind = 'goal' THEN
    CASE p_operation
      WHEN 'list' THEN
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', goal.id, 'title', goal.title, 'dueDate', goal.due_date,
          'milestones', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
              'id', milestone.id, 'goalId', milestone.goal_id, 'title', milestone.title,
              'dueDate', milestone.due_date, 'progress', milestone.progress
            ) ORDER BY milestone.due_date NULLS LAST, milestone.id COLLATE "C")
            FROM muse_web.milestones AS milestone WHERE milestone.goal_id = goal.id
          ), '[]'::jsonb)
        ) ORDER BY goal.due_date NULLS LAST, goal.id COLLATE "C"), '[]'::jsonb)
        INTO result FROM muse_web.goals AS goal;
      WHEN 'insert' THEN
        INSERT INTO muse_web.goals (id, title, due_date) VALUES (p_id, p_data->>'title', (p_data->>'dueDate')::date)
        RETURNING jsonb_build_object('id', id, 'title', title, 'dueDate', due_date) INTO result;
      WHEN 'update' THEN
        UPDATE muse_web.goals SET title = p_data->>'title', due_date = (p_data->>'dueDate')::date WHERE id = p_id
        RETURNING jsonb_build_object('id', id, 'title', title, 'dueDate', due_date) INTO result;
      WHEN 'delete' THEN
        DELETE FROM muse_web.goals WHERE id = p_id;
        result := to_jsonb(FOUND);
      ELSE
        RAISE invalid_parameter_value USING MESSAGE = 'Unsupported operation';
    END CASE;
  ELSIF p_kind = 'milestone' THEN
    CASE p_operation
      WHEN 'insert' THEN
        INSERT INTO muse_web.milestones (id, goal_id, title, due_date, progress)
        SELECT p_id, id, p_data->>'title', (p_data->>'dueDate')::date, (p_data->>'progress')::integer
        FROM muse_web.goals WHERE id = p_data->>'goalId' FOR KEY SHARE
        RETURNING jsonb_build_object('id', id, 'goalId', goal_id, 'title', title, 'dueDate', due_date, 'progress', progress)
        INTO result;
      WHEN 'update' THEN
        UPDATE muse_web.milestones SET title = p_data->>'title', due_date = (p_data->>'dueDate')::date,
          progress = (p_data->>'progress')::integer WHERE id = p_id AND goal_id = p_data->>'goalId'
        RETURNING jsonb_build_object('id', id, 'goalId', goal_id, 'title', title, 'dueDate', due_date, 'progress', progress)
        INTO result;
      WHEN 'delete' THEN
        DELETE FROM muse_web.milestones WHERE id = p_id AND goal_id = p_data->>'goalId';
        result := to_jsonb(FOUND);
      ELSE
        RAISE invalid_parameter_value USING MESSAGE = 'Unsupported operation';
    END CASE;
  ELSE
    RAISE invalid_parameter_value USING MESSAGE = 'Unsupported kind';
  END IF;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.muse_web_goals(text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.muse_web_goals(text, text, text, text, jsonb) TO anon;
NOTIFY pgrst, 'reload schema';
COMMIT;
