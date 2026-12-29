-- Personal keys an AI assistant presents to read the account through /api/mcp.
-- Only the SHA-256 digest is stored, as for sessions: the key is shown once.
-- They are credentials: never part of a backup and never shown to administrators.
CREATE TABLE agent_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  token_hash text NOT NULL UNIQUE,
  -- What the owner recognises a key by, once it can no longer be read.
  last_four text NOT NULL CHECK (char_length(last_four) = 4),
  -- NULL never expires.
  expires_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_keys_user_id_idx ON agent_keys(user_id);
