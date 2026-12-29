# Deployment

PaceNotes runs as one web process backed by PostgreSQL 18. It serves HTTP routes and `/sync` WebSocket collaboration on the same origin and port, and applies database migrations before accepting traffic.

## Required settings

Set these environmental variables:

| Setting               | Purpose                                                        | Default  |
| --------------------- | -------------------------------------------------------------- | -------- |
| `DATABASE_URL`        | PostgreSQL 18 connection string                                | Required |
| `RATE_LIMIT_SALT`     | Random value used to hash client addresses for creation limits | Required |
| `GOOGLE_MAPS_API_KEY` | Restricted browser key for the enabled Google Maps Platform    | Required |
| `GOOGLE_MAP_ID`       | Public Google cloud map ID                                     | Required |
| `PORT`                | Web listen port                                                | `3000`   |

Create `RATE_LIMIT_SALT` locally. Compose sets `DATABASE_URL` and `PORT` for the web service. If you use a separate database, get its `DATABASE_URL`.

### Prepare the environment file

If `.env` does not exist, copy the template:

```sh
cp .env.example .env
```

Generate a rate-limit salt:

```sh
openssl rand -hex 32
```

Copy the output to `RATE_LIMIT_SALT` in `.env`. Use a different salt in each environment.

For the production stack in `compose.yaml`, run `openssl rand -hex 32` again. Set `POSTGRES_PASSWORD` to this second value. Use the hex output without changes because Compose puts the password in the web service's database URL. Keep the password and salt in your deployment secret store. For an existing database, follow [Existing Compose volumes](#existing-compose-volumes).

For a web process outside Compose, replace the local `DATABASE_URL` in `.env` and set the web port. Store the full database URL as a secret:

```dotenv
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DATABASE
PORT=3000
```

## Google Maps Platform setup

### 1. Create the Google Cloud project

1. Open [Google Maps Platform](https://console.cloud.google.com/google/maps-apis/start).
2. Create or select a Google Cloud project.
3. Link a billing account. Google requires billing for the production Maps JavaScript API, Routes API, Directions API (Legacy), Places API (New), and Places UI Kit.

### 2. Enable the five Google interfaces

Enable these interfaces in the selected project:

1. [Maps JavaScript API](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)
2. [Routes API](https://console.cloud.google.com/apis/library/routes.googleapis.com)
3. [Directions API (Legacy)](https://console.cloud.google.com/apis/library/directions-backend.googleapis.com)
4. [Places API (New)](https://console.cloud.google.com/apis/library/places-backend.googleapis.com)
5. [Places UI Kit](https://console.cloud.google.com/apis/library/placewidgets.googleapis.com)

PaceNotes loads the Maps JavaScript `maps`, `marker`, `places`, and `routes` libraries. The Place class and new autocomplete use Places API (New), place details use Places UI Kit, and route computation uses Routes API. When Routes API returns no transit route, PaceNotes falls back to the Directions service, which uses Directions API (Legacy).

### 3. Create and restrict the browser key

1. Open [Google Maps Platform credentials](https://console.cloud.google.com/project/_/google/maps-apis/credentials).
2. Select **Create credentials**, then **API key**.
3. Edit the new key.
4. Under **Application restrictions**, select **Websites**.
5. For development, add `http://localhost:3000/*` and `http://127.0.0.1:3000/*`.
6. For production, add only the exact HTTPS site, such as `https://trips.example.com/*`.
7. Under **API restrictions**, select **Restrict key**.
8. Select Maps JavaScript API, Routes API, Directions API (Legacy), Places API (New), and Places UI Kit.
9. Save the key and copy it to `GOOGLE_MAPS_API_KEY`.

The browser key is visible to browser users. Website and interface restrictions control its use. Do not reuse it for server requests.

### 4. Create the map ID

1. Open [Google Maps Management](https://console.cloud.google.com/google/maps-apis/studio/maps).
2. Select **Create map ID**.
3. Enter a name such as `PaceNotes web`.
4. Select **JavaScript** and **Vector**.
5. Save the map ID and copy it to `GOOGLE_MAP_ID`.

Google requires a map ID for Advanced Markers.

### 5. Set billing alerts and quotas

1. Create a [Cloud Billing budget and alert](https://cloud.google.com/billing/docs/how-to/budgets).
2. Review and configure quota alerts and limits for Maps JavaScript API, Routes API, Directions API (Legacy), Places API (New), and Places UI Kit.

Google setup references:

- [Maps JavaScript API setup](https://developers.google.com/maps/documentation/javascript/get-api-key)
- [Routes Library setup](https://developers.google.com/maps/documentation/javascript/routes/start)
- [Directions Service setup](https://developers.google.com/maps/documentation/javascript/legacy/directions)
- [Places UI Kit setup](https://developers.google.com/maps/documentation/javascript/places-ui-kit/get-started)
- [Map ID setup](https://developers.google.com/maps/documentation/javascript/map-ids/get-map-id)
- [API key security](https://developers.google.com/maps/api-security-best-practices)

### Optional server key

Set `GOOGLE_MAPS_SERVER_API_KEY` to a separate key restricted to **Places API (New)** and **Routes API**. Add **Maps Static API** only for [Google map previews](#trip-link-previews).

If the server has a fixed public egress IP address, restrict the key to that address.

## Run the application

Validate the Compose configuration and start the one-host stack:

```sh
docker compose config --quiet
docker compose up -d
```

The stack starts PostgreSQL and a private, memory-only Valkey cache. Restarting the web service keeps cached Google results until they expire. Restarting Valkey clears them. Outside Compose, set `PACENOTES_GOOGLE_CACHE_URL` to a private Valkey instance with persistence and command logging disabled, or leave it unset for an in-process cache.

Only the web service can reach the database on the internal Compose network. It waits for PostgreSQL to become healthy and applies database migrations before serving HTTP and `/sync` WebSocket traffic on port 3000.

Put a reverse proxy with TLS in front of the web process:

- Route normal HTTP requests and WebSocket upgrades for `/sync` to port 3000. Browsers connect to `/sync` with `ws://` locally and `wss://` through production TLS.
- Preserve the public `Host` header and set `X-Forwarded-Proto: https` for link previews. Forward `/og/` to the app. Do not cache trip pages or their images at the proxy.
- Forward `/media/*` to the web process with the original headers and `Content-Length`. Do not cache file responses. If uploads are on, allow request bodies of at least 10 MiB. See [Images and attachments](#images-and-attachments).
- Keep PostgreSQL private on the internal network.
- If you enable sign-in or the external API, also route their paths to the same public origin and web process as described below.

Verify the running service:

1. Open the app and confirm that place search, place details, the map, markers, and route legs load.
2. Check `/health/ready` (runs a database query), `/health/live` (confirms the web process can answer), and `/health/providers`.

## Optional features

### Images and attachments

Uploads are on by default. To disable image and file uploads for all trips, add this line to `.env`:

```dotenv
PACENOTES_UPLOADS_ENABLED=false
```

Restart the web process. With Docker Compose, run `docker compose up -d web`. Reload open trip pages to hide the upload buttons. The server rejects new uploads with HTTP 403.

Keep the storage settings and files in place. Editors can still view, download, and delete existing files. They can also select photos from Google Maps.

<details>
<summary>Configure local disk, private S3 storage, and proxy limits</summary>

PaceNotes stores uploaded files separately from PostgreSQL. Each file can be up to 10 MiB, so configure the reverse proxy to accept request bodies of at least 10 MiB. Forward `/media/*` requests to the web process with the original headers and `Content-Length` (do not convert uploads to chunked transfer without a body length). Do not serve stored files directly or cache `/media/*` responses. Only trip editors can open uploaded files; a public itinerary excludes them. PaceNotes does not copy Google photos into file storage.

#### Local disk

Leave all `PACENOTES_S3_*` settings empty to use local disk.

- On a host, the web process writes to `$HOME/.pacenotes/media/`. To change the storage root, set `PACENOTES_MEDIA_DIR` to an absolute path outside the project and the web root, accessible only to the web process. PaceNotes creates the `media/` subdirectory on the first upload.
- Both Compose stacks mount a named `media-data` volume at `/var/lib/pacenotes`. Each Compose project has its own volume, and a web process running on the host does not use the development container's volume.
- With `docker run`, pass `-v media-data:/var/lib/pacenotes` before the image name and reuse the same volume when replacing the container. Do not set `PACENOTES_MEDIA_DIR` to a host path inside the container.
- Both the published Nix image and the local Docker build run as UID `1000` and GID `1000`. Docker initializes a new empty volume with the right owner and permissions. For a bind mount or an existing volume, grant ownership to `1000:1000` with mode `0700` on directories and `0600` on files.

#### S3 bucket

Grant the web process only `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject` on `arn:aws:s3:::BUCKET/media/*` (replacing `BUCKET` with your bucket name). No bucket list permission is needed. If the bucket uses a customer-managed AWS KMS key, also allow `kms:GenerateDataKey` and `kms:Decrypt` on that key.

Set the first four server values in the environment or the Compose `.env` file (the last two are optional):

| Setting                          | Value                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `PACENOTES_S3_BUCKET`            | Bucket name, without a path                                                                        |
| `PACENOTES_S3_REGION`            | Bucket region, for example `us-east-1`                                                             |
| `PACENOTES_S3_ACCESS_KEY_ID`     | Access key ID                                                                                      |
| `PACENOTES_S3_SECRET_ACCESS_KEY` | Secret access key                                                                                  |
| `PACENOTES_S3_SESSION_TOKEN`     | Optional session token, only for temporary credentials                                             |
| `PACENOTES_S3_ENDPOINT`          | Optional HTTPS origin for an S3-compatible service, for example `https://storage.example.com:9000` |

For AWS S3, leave `PACENOTES_S3_ENDPOINT` empty. For MinIO or another S3-compatible service, set it to the API origin without credentials, a bucket, a path, or a query; PaceNotes puts the bucket name in the request path for custom endpoints. HTTP works only on loopback for local development.

Keep credentials in a secret store. If you use temporary credentials, replace them and restart the web process before they expire. An incomplete S3 configuration or a service failure stops file operations; PaceNotes does not fall back to local disk on an error.

#### Moving file storage

To move between directories, buckets, or local disk and S3, stop the web process and copy the `media/` files to the new location. Keep all relative paths and object keys under `media/` unchanged. Update the storage settings before restarting the web process.

</details>

### Trip link previews

<details>
<summary>Configure link preview dependencies and optional Google map previews</summary>

The Docker images and Nix development shell include `rsvg-convert`, Inter, and Noto Sans CJK. For a native installation on Debian, install `librsvg2-bin`, `fonts-inter`, and `fonts-noto-cjk`.

The first image request creates the preview. If the selected route, title, or dates change, PaceNotes updates the preview after midnight UTC. Chat apps can keep their own copies for longer.

By default, the preview shows the trip text. Set `PACENOTES_GOOGLE_MAP_PREVIEWS=true` and allow **Routes API** and **Maps Static API** on `GOOGLE_MAPS_SERVER_API_KEY`. Do not use the browser key. Each map can cost up to 32 route requests and one map request. Each server process limits each preview to four map requests per minute. Additional requests get the text image.

</details>

### Optional sign-in

<details>
<summary>Require OpenID Connect sign-in before editing</summary>

By default, PaceNotes runs in link-only mode: leave all `PACENOTES_AUTH_*` and `PACENOTES_OIDC_*` settings unset to keep link-only editing.

To require sign-in before editing, register one confidential web client with your OpenID Connect provider using the exact callback `https://YOUR-HOST/auth/callback`, and set these four values on the web process:

| Setting                        | Value                                       |
| ------------------------------ | ------------------------------------------- |
| `PACENOTES_AUTH_ORIGIN`        | The public PaceNotes origin, without a path |
| `PACENOTES_OIDC_ISSUER`        | The provider's issuer URL                   |
| `PACENOTES_OIDC_CLIENT_ID`     | The registered client ID                    |
| `PACENOTES_OIDC_CLIENT_SECRET` | The registered client secret                |

Operational rules for sign-in mode:

- Use HTTPS outside loopback development.
- Both Compose files pass these settings to the web process.
- Keep `PACENOTES_OIDC_CLIENT_SECRET` out of browser settings and logs.
- If your provider registers a specific token authentication method for the client, set `PACENOTES_OIDC_TOKEN_AUTH_METHOD` to `client_secret_basic` or `client_secret_post`. The provider must support the selected method. By default, PaceNotes uses `client_secret_basic`. It uses `client_secret_post` if the provider lists that method but does not list `client_secret_basic`.
- An incomplete configuration prevents startup. A provider outage does not restore anonymous editing.
- By default, any account accepted by the issuer can sign in. To restrict admission, set `PACENOTES_OIDC_CLAIM` and `PACENOTES_OIDC_CLAIM_VALUE` together; the signed claim must equal that string or contain it as an array entry.
- Accounts are keyed by issuer and subject, not email. A fresh provider sign-in is required at least every 30 days for continued credential use.

#### Enabling or changing sign-in

1. Back up PostgreSQL.
2. Apply the included database migrations.
3. Restart all web processes with the same sign-in settings.

Existing trips default to private in sign-in mode. A signed-in editor with the trip URL can enable anonymous itinerary viewing in the planner. Disabling sign-in restores link-only editing for **all** trips, including trips previously marked private. Do not disable sign-in as an outage workaround. See [Access modes and authentication](architecture.md#access-modes-and-authentication) for the access rules in both modes.

</details>

### Optional external API and MCP

<details>
<summary>Enable JSON-RPC v1, WebSocket/SSE events, and Remote MCP</summary>

Set `PACENOTES_EXTERNAL_ENABLED=true` to enable `/api/v1/rpc`, `/api/v1/events`, `/api/v1/ws`, `/api/v1/openrpc.json`, and `/mcp`. The default is `false`. Read [external API and MCP](external-api.md) before exposing these paths.

- This switch does not enable browser sign-in.
- With OpenID Connect configured, route `/.well-known/*`, `/oauth/*`, and `/auth/*` to the same public origin. Clients authenticate with browser OAuth or an API key from `/auth/account`.
- Route HTTP requests and WebSocket upgrades for `/api/v1/ws` and `/sync`, along with `/api/v1/*` and `/mcp`, to the same web process.
- The external API and MCP cannot delete a trip.
- Use HTTPS and keep request paths, headers, bodies, and query strings out of access logs.

External place search and trip creation without an explicit valid IANA `timeZone` require the [server key](#optional-server-key). A Place Details request for `timeZone.id` uses a paid Pro SKU; set Places project quotas and billing alerts.

#### Allowed browser origins and rate limits

Set `PACENOTES_EXTERNAL_ALLOWED_ORIGINS` to a comma-separated list of exact browser origins allowed to use MCP or the JSON-RPC WebSocket. Do not use a wildcard in this list. A server client without an `Origin` header can connect. HTTP JSON-RPC and SSE allow cross-origin browser requests, so keep trip IDs private.

These optional settings control requests per minute and must be positive integers:

| Setting                                | Default |
| -------------------------------------- | ------: |
| `PACENOTES_EXTERNAL_CLIENT_RPM`        |     120 |
| `PACENOTES_EXTERNAL_TRIP_RPM`          |     240 |
| `PACENOTES_EXTERNAL_SEARCH_CLIENT_RPM` |      30 |
| `PACENOTES_EXTERNAL_SEARCH_TRIP_RPM`   |      60 |

The separate trip creation limit stays at 10 per client address per hour. Google project quotas are still required for paid calls. Add the external settings to `.env` for either Compose file; both files pass them to the web process.

</details>

### Optional MOTIS routing

<details>
<summary>Enable server-side Japan public transport routing with MOTIS</summary>

Review [the route data sources](routes.md) before enabling MOTIS.

Optional server-only routing settings:

- `MOTIS_DATA_DIR`: Private, writable timetable directory managed by one PaceNotes server. In Compose, set `MOTIS_DATA_DIR=/var/lib/pacenotes/motis` to reuse the persistent application volume. The application image includes MOTIS. Outside Docker, put MOTIS 2.11.4 and curl on `PATH` (included in the Nix shell).
- `ODPT_ACCESS_TOKEN`: Optional server secret for additional ODPT schedules and realtime updates. Supply it at runtime, not during the image build. Review [ODPT terms](https://developer.odpt.org/terms) before use. Do not publish the volume.
- `MOTIS_URL`: External MOTIS base URL. Takes precedence over local management and disables local downloads. To migrate from the old Compose profile, remove `MOTIS_URL=http://motis:8080`, set `MOTIS_DATA_DIR` as above and run `docker compose up -d --remove-orphans` after checking for other orphaned services.
- `MOTIS_TIMEOUT_MS`: One shared MOTIS batch deadline in milliseconds. The default is `5000` and the maximum is `60000`.

Keep these settings server-side. With neither routing option, Google supplies every route. During the initial background import or an outage, PaceNotes stays available and falls back to Google. Check `/health/providers` for routing readiness. Managed routing uses loopback ports 8080 and, with ODPT enabled, 8090. Do not expose these ports. Anonymous readers in sign-in mode do not use MOTIS.

</details>

### Custom exchange-rate endpoint

<details>
<summary>Override the Frankfurter currency conversion URL</summary>

Set `FRANKFURTER_URL` on the web process to change the server-only exchange-rate endpoint for trip expenses. The default is `https://api.frankfurter.dev`.

</details>

## Backups, migrations, and upgrades

Stop the web process before you back up PostgreSQL and the matching `media/` files. Use a tool that supports PostgreSQL 18. Include the `media-data` volume, the host directory, or the S3 prefix in the backup. Keep backups private. Test a restore with a separate database and file store. Restore both from the same point in time before you start the web process.

If your S3 bucket keeps old object versions, deleting a file in PaceNotes can leave a copy in the bucket. Set the retention period for old versions and backups to match your deletion policy.

Follow this upgrade flow:

1. Back up PostgreSQL and the uploaded files.
2. Pull or build the new PaceNotes image.
3. Replace the web process. The new process applies database migrations before it starts serving traffic.
4. Check `/health/ready` and `/health/live`.
