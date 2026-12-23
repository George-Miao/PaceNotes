CREATE TABLE recent_trips (
  account_id uuid NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  trip_id varchar(32) NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, trip_id)
);
--> statement-breakpoint
CREATE INDEX recent_trips_trip_idx ON recent_trips(trip_id);
