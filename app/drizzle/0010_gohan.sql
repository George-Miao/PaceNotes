CREATE TABLE gohan_connections (
  account_id uuid PRIMARY KEY REFERENCES auth_accounts(id) ON DELETE CASCADE,
  origin text NOT NULL,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  user_id bigint NOT NULL,
  name text NOT NULL,
  encrypted_token bytea NOT NULL
);
--> statement-breakpoint
CREATE TABLE gohan_pending (
  account_id uuid PRIMARY KEY REFERENCES auth_accounts(id) ON DELETE CASCADE,
  origin text NOT NULL,
  id uuid NOT NULL,
  user_id bigint NOT NULL,
  name text NOT NULL,
  encrypted_token bytea NOT NULL,
  snapshot text NOT NULL,
  expires_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX gohan_pending_expiry_idx ON gohan_pending(expires_at);
--> statement-breakpoint
CREATE FUNCTION gohan_forget_identity() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  DELETE FROM gohan_pending WHERE account_id = NEW.id;
  DELETE FROM gohan_connections WHERE account_id = NEW.id;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER gohan_admission_changed AFTER UPDATE OF admitted_at, admission_policy ON auth_accounts
  FOR EACH ROW WHEN (NEW.admitted_at IS NULL OR OLD.admission_policy IS DISTINCT FROM NEW.admission_policy)
  EXECUTE FUNCTION gohan_forget_identity();
