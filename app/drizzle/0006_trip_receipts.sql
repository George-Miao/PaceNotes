ALTER TABLE external_idempotency ADD COLUMN trip_id varchar(32);

-- Some older clients stored JSON text as a JSON string instead of an object.
UPDATE external_idempotency
SET response = (response #>> '{}')::jsonb
WHERE jsonb_typeof(response) = 'string' AND pg_input_is_valid(response #>> '{}', 'jsonb');

UPDATE external_idempotency AS receipt
SET trip_id = trips.id
FROM trips
WHERE trips.id = CASE
  WHEN receipt.method = 'trip.create' THEN receipt.response->>'id'
  WHEN receipt.scope LIKE 'trip:%' THEN substring(receipt.scope FROM 6)
END;

DELETE FROM external_idempotency WHERE trip_id IS NULL OR expires_at <= now();
ALTER TABLE external_idempotency ALTER COLUMN trip_id SET NOT NULL;
ALTER TABLE external_idempotency ADD CONSTRAINT external_idempotency_trip_id_trips_id_fk
  FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE;
CREATE INDEX external_idempotency_trip_idx ON external_idempotency (trip_id);
