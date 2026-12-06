CREATE TABLE records (
  kind TEXT NOT NULL CHECK (kind IN ('subscription', 'todo', 'reminder')),
  id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  PRIMARY KEY (kind, id)
);
