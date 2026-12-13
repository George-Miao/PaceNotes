CREATE TABLE auth_oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL,
  redirect_uris text[] NOT NULL,
  allows_refresh boolean NOT NULL
);

-- One row per key, or per (account, public client, resource) consent. No trip data.
CREATE TABLE auth_external_grants (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  client_id uuid REFERENCES auth_oauth_clients(id) ON DELETE CASCADE,
  resource text NOT NULL,
  name varchar(100) NOT NULL,
  key_hash varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT auth_grant_kind CHECK ((client_id IS NULL) = (key_hash IS NOT NULL)),
  CONSTRAINT auth_grant_client UNIQUE (account_id, client_id, resource)
);

CREATE TABLE auth_oauth_codes (
  grant_id uuid PRIMARY KEY REFERENCES auth_external_grants(id) ON DELETE CASCADE,
  hash varchar(64) NOT NULL,
  redirect_uri text NOT NULL,
  challenge varchar(43) NOT NULL,
  expires_at timestamptz NOT NULL,
  spent boolean NOT NULL DEFAULT false
);

CREATE TABLE auth_oauth_tokens (
  hash varchar(64) PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES auth_external_grants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at timestamptz NOT NULL,
  spent boolean NOT NULL DEFAULT false
);
CREATE INDEX auth_oauth_tokens_grant_idx ON auth_oauth_tokens(grant_id);

-- Notifications are delivered only after the revocation commits, including cascaded deletes.
CREATE FUNCTION auth_notify_grant_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('pacenotes_credential_ended', OLD.id::text);
  RETURN NULL;
END;
$$;
CREATE TRIGGER auth_grant_deleted AFTER DELETE ON auth_external_grants
  FOR EACH ROW EXECUTE FUNCTION auth_notify_grant_revocation();

-- A subsequent successful sign-in must not resurrect credentials invalidated by a denial
-- or admitted under a different operator policy. Normal successful re-admission renews keys.
CREATE FUNCTION auth_invalidate_account_grants() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  DELETE FROM auth_external_grants WHERE account_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER auth_admission_changed AFTER UPDATE OF admitted_at, admission_policy ON auth_accounts
  FOR EACH ROW WHEN (NEW.admitted_at IS NULL OR OLD.admission_policy IS DISTINCT FROM NEW.admission_policy)
  EXECUTE FUNCTION auth_invalidate_account_grants();
