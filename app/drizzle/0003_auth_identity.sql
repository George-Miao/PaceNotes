CREATE TABLE "auth_accounts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "issuer" text NOT NULL,
  "subject" varchar(255) NOT NULL,
  "admission_policy" varchar(64) NOT NULL,
  "admitted_at" timestamptz,
  CONSTRAINT "auth_accounts_issuer_subject" UNIQUE ("issuer", "subject")
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
  "token_hash" varchar(64) PRIMARY KEY,
  "account_id" uuid NOT NULL REFERENCES "auth_accounts" ("id") ON DELETE CASCADE,
  "expires_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX "auth_sessions_account_idx" ON "auth_sessions" ("account_id");
--> statement-breakpoint
CREATE INDEX "auth_sessions_expiry_idx" ON "auth_sessions" ("expires_at");
--> statement-breakpoint
CREATE TABLE "auth_login_attempts" (
  "binding_hash" varchar(64) PRIMARY KEY,
  "state" text NOT NULL,
  "nonce" text NOT NULL,
  "verifier" text NOT NULL,
  "return_to" text NOT NULL,
  "admission_policy" varchar(64) NOT NULL,
  "expires_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX "auth_login_attempts_expiry_idx" ON "auth_login_attempts" ("expires_at");
--> statement-breakpoint
CREATE FUNCTION notify_auth_session_revoked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('pacenotes_session_revoked', OLD.account_id::text);
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_session_revoked AFTER DELETE ON auth_sessions
FOR EACH ROW EXECUTE FUNCTION notify_auth_session_revoked();
