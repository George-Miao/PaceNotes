# Deployment

PaceNotes runs as one web process backed by PostgreSQL 18. It serves HTTP routes and `/sync` WebSocket collaboration on the same origin and port, and applies database migrations before accepting traffic.

## Required settings

Set these values on the web process:

| Setting | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL 18 connection string | Required |
| `RATE_LIMIT_SALT` | Long random value used to hash client addresses for creation limits | Required |
| `GOOGLE_MAPS_API_KEY` | Restricted browser key for the enabled Google Maps Platform products | Required |
| `GOOGLE_MAP_ID` | Public Google cloud map ID for Advanced Markers | Required |
| `PORT` | Web listen port | `3000` |

Optional server-only currency setting:

- `FRANKFURTER_URL`: Exchange-rate endpoint for trip expenses. The default is `https://api.frankfurter.dev`.

Only `GOOGLE_MAPS_API_KEY` comes from Google as a credential. `GOOGLE_MAP_ID` is a public identifier, not a secret. Create `RATE_LIMIT_SALT` locally. Compose sets `DATABASE_URL` and `PORT` for the web service. If you use a separate database, get its `DATABASE_URL` from the PostgreSQL operator.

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

## Trip link previews

The Docker images and Nix development shell include `rsvg-convert`, Inter, and Noto Sans CJK. For a native installation on Debian, install `librsvg2-bin`, `fonts-inter`, and `fonts-noto-cjk`.

The first image request creates the preview. If the selected route, title, or dates change, PaceNotes updates the preview after midnight UTC. Chat apps can keep their own copies for longer.

By default, the preview shows the trip text. A server key alone does not enable maps. [Google's standard terms](https://developers.google.com/maps/faq#tos_staticmaps_reuse) require Google to serve static maps directly. PaceNotes puts the trip text beside the map and serves the image to chat apps. Leave `PACENOTES_GOOGLE_MAP_PREVIEWS` off unless your agreement with Google permits this use.

If you have that permission, set `PACENOTES_GOOGLE_MAP_PREVIEWS=true` and allow **Routes API** and **Maps Static API** on the existing `GOOGLE_MAPS_SERVER_API_KEY`. Do not use the browser key. Set quotas on both services. Each map can cost up to 32 route requests and one map request. Each server process limits each preview to four map requests per minute. Additional requests get the text image. PaceNotes keeps the daily itinerary inputs, not Google images or route geometry.

The map shows the paths Google can calculate for the selected itinerary, in the day colors. It can differ from the planner, especially for MOTIS transit, routes outside Google's timetable, and custom transfers. If there is no server key or Google returns no usable map, the preview shows the trip text instead.

## Google Maps Platform setup

Use separate Google Cloud projects for development and production. PaceNotes stores only Google Place IDs; Google names, addresses, coordinates, reviews, and photos stay in memory and render only on allowed Google map and Places UI Kit surfaces.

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

## Run the application

Validate the Compose configuration and start the one-host stack:

```sh
docker compose config --quiet
docker compose up -d
```

The stack starts PostgreSQL and waits for it to become healthy. Only the web service can reach the database on the internal Compose network. Compose does not publish a database port. The web service applies database migrations before serving HTTP and `/sync` WebSocket traffic on port 3000.

Put a reverse proxy with TLS in front of the web process:

- Route normal HTTP requests and WebSocket upgrades for `/sync` to port 3000. Browsers connect to `/sync` with `ws://` locally and `wss://` through production TLS.
- Preserve the public `Host` header and set `X-Forwarded-Proto: https` for link previews. Forward `/og/` to the app. Do not cache trip pages or their images at the proxy.
- Keep PostgreSQL private on the internal network.
- If you enable sign-in or the external API, also route their paths to the same public origin and web process as described below.

Verify the running service:

1. Open the app and confirm that place search, place details, the map, markers, and route legs load.
2. Check `/health/ready` (runs a database query), `/health/live` (confirms the web process can answer), and `/health/providers`.

### Existing Compose volumes

PostgreSQL sets the initial password only when it creates a database. A change to `POSTGRES_PASSWORD` in `.env` does not change the password in an existing volume.

1. Back up PostgreSQL. Keep the same production Compose project and volume.
2. Set `POSTGRES_PASSWORD` and `RATE_LIMIT_SALT` as described above.
3. Stop the web service and start the database with the private network settings:

   ```sh
   docker compose stop web
   docker compose up -d --wait db
   docker compose exec db psql -U pacenotes -d pacenotes -c '\password pacenotes'
   ```

4. At both prompts, enter the new `POSTGRES_PASSWORD`. Do not put it on the command line.
5. Run `docker compose up -d --wait` and check `/health/ready`.

For local development, `compose.dev.yaml` uses the `pacenotes-dev` project. It publishes PostgreSQL and the web service only on `127.0.0.1`. To use a different local database port, set `POSTGRES_PORT` and change the port in the host's `DATABASE_URL`. Older development volumes belong to the `pacenotes` project. On a development host with no production data, add `-p pacenotes` to the development Compose commands to reuse that volume. Never run the development stack against a production volume.

## Optional sign-in

By default, PaceNotes runs in link-only mode: leave all `PACENOTES_AUTH_*` and `PACENOTES_OIDC_*` settings unset to keep link-only editing.

To require sign-in before editing, register one confidential web client with your OpenID Connect provider using the exact callback `https://YOUR-HOST/auth/callback`, and set these four values on the web process:

| Setting | Value |
| --- | --- |
| `PACENOTES_AUTH_ORIGIN` | The public PaceNotes origin, without a path |
| `PACENOTES_OIDC_ISSUER` | The provider's issuer URL |
| `PACENOTES_OIDC_CLIENT_ID` | The registered client ID |
| `PACENOTES_OIDC_CLIENT_SECRET` | The registered client secret |

Operational rules for sign-in mode:

- Use HTTPS outside loopback development.
- Both Compose files pass these settings to the web process.
- Keep `PACENOTES_OIDC_CLIENT_SECRET` out of browser settings and logs.
- If your provider registers a specific token authentication method for the client, set `PACENOTES_OIDC_TOKEN_AUTH_METHOD` to `client_secret_basic` or `client_secret_post`. The provider must support the selected method. By default, PaceNotes uses `client_secret_basic`. It uses `client_secret_post` if the provider lists that method but does not list `client_secret_basic`.
- An incomplete configuration prevents startup. A provider outage does not restore anonymous editing.
- By default, any account accepted by the issuer can sign in. To restrict admission, set `PACENOTES_OIDC_CLAIM` and `PACENOTES_OIDC_CLAIM_VALUE` together; the signed claim must equal that string or contain it as an array entry.
- Accounts are keyed by issuer and subject, not email. A fresh provider sign-in is required at least every 30 days for continued credential use.

### Enabling or changing sign-in

1. Back up PostgreSQL.
2. Apply the included database migrations.
3. Restart all web processes with the same sign-in settings.

Existing trips default to private in sign-in mode. A signed-in editor with the trip URL can enable anonymous itinerary viewing in the planner. Disabling sign-in restores link-only editing for **all** trips, including trips previously marked private. Do not disable sign-in as an outage workaround. See [security](security.md) for the access rules in both modes.

## Optional external API and MCP

Set `PACENOTES_EXTERNAL_ENABLED=true` to enable `/api/v1/rpc`, `/api/v1/events`, `/api/v1/ws`, `/api/v1/openrpc.json`, and `/mcp`. The default is `false`. Read [external API and MCP](external-api.md) before exposing these paths.

- This switch does not enable browser sign-in.
- With OpenID Connect configured, route `/.well-known/*`, `/oauth/*`, and `/auth/*` to the same public origin. Clients authenticate with browser OAuth or an API key from `/auth/account`.
- Route HTTP requests and WebSocket upgrades for `/api/v1/ws` and `/sync`, along with `/api/v1/*` and `/mcp`, to the same web process.
- The external API and MCP cannot delete a trip.
- Use HTTPS and keep request paths, headers, bodies, and query strings out of access logs.

### Server-side Google key

For external place search and trip creation without an explicit valid IANA `timeZone`, set `GOOGLE_MAPS_SERVER_API_KEY`:

- Restrict the server key to Places API (New) for place search and time zones. See [Trip link previews](#trip-link-previews) before you allow other services on this key.
- If the server has a fixed public egress address, restrict the key to that address too.
- Do not place this key in browser configuration.
- A Place Details request for `timeZone.id` uses a paid Pro SKU; set Places project quotas and billing alerts. A trip creation call with an explicit valid `timeZone` does not need this lookup.

### Allowed browser origins and rate limits

Set `PACENOTES_EXTERNAL_ALLOWED_ORIGINS` to a comma-separated list of exact browser origins allowed to use MCP or the JSON-RPC WebSocket. Do not use a wildcard in this list. A server client without an `Origin` header can connect. HTTP JSON-RPC and SSE allow cross-origin browser requests, so keep trip IDs private.

These optional settings control requests per minute and must be positive integers:

| Setting | Default |
| --- | ---: |
| `PACENOTES_EXTERNAL_CLIENT_RPM` | 120 |
| `PACENOTES_EXTERNAL_TRIP_RPM` | 240 |
| `PACENOTES_EXTERNAL_SEARCH_CLIENT_RPM` | 30 |
| `PACENOTES_EXTERNAL_SEARCH_TRIP_RPM` | 60 |

The separate trip creation limit stays at 10 per client address per hour. Google project quotas are still required for paid calls. Add the external settings to `.env` for either Compose file; both files pass them to the web process.

## Optional MOTIS routing

Review [the route data sources](routes.md) before enabling MOTIS.

Optional server-only routing settings:

- `MOTIS_URL`: MOTIS base URL. When absent, Google supplies every route.
- `MOTIS_TIMEOUT_MS`: One shared MOTIS batch deadline in milliseconds. The default is `5000` and the maximum is `60000`.

Keep both settings out of browser public configuration. The PaceNotes server sends only bounded, validated Japan public transport requests to MOTIS. Anonymous readers in sign-in mode do not use MOTIS. Link-only editors and signed-in editors can use it.

The optional Compose profile uses the public `ghcr.io/george-miao/pacenotes-motis:latest` image and keeps port 8080 on the private Compose network. Add these values to `.env`:

```dotenv
MOTIS_URL=http://motis:8080
MOTIS_TIMEOUT_MS=5000
```

Start the profile:

```sh
docker compose --profile motis up -d
```

PaceNotes starts normally even when MOTIS is unavailable by falling back to Google.

## Outbound HTTPS certificates

The published Nix image uses the NSS 3.131.1 CA bundle and excludes the Comodo AAA Services root. Local Docker builds install Debian CA certificates and exclude the eMudhra G3 and Comodo AAA roots. Both images use their system CA bundle instead of Node's older built-in roots. Rebuild or pull the new image and replace the web container to apply certificate updates.

If an egress proxy signs outbound HTTPS requests with a private CA, obtain its root certificate from the network operator and add a local `compose.override.yaml` next to `compose.yaml`:

```yaml
services:
  web:
    environment:
      NODE_EXTRA_CA_CERTS: /run/certs/egress-ca.pem
    volumes:
      - /path/to/egress-ca.pem:/run/certs/egress-ca.pem:ro
```

Replace the host path with the path to the PEM file, then restart the web service so Node reads the file. Keep TLS certificate checks enabled.

## Backups, migrations, and upgrades

Back up PostgreSQL with a tool that supports PostgreSQL 18, and test restore steps on a separate database.

Follow this upgrade flow:

1. Back up PostgreSQL.
2. Pull or build the new PaceNotes image.
3. Replace the web process. The new process applies database migrations before it starts serving traffic.
4. Check `/health/ready` and `/health/live`.
