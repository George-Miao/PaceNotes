ALTER TABLE trips ADD COLUMN preview_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;

CREATE TABLE trip_images (
  trip_id varchar(32) PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  version varchar(24) NOT NULL,
  revision timestamptz NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  png bytea NOT NULL
);
