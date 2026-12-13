# Deployment

## Required settings

Set these values on the web process:

- `DATABASE_URL`: PostgreSQL connection string.
- `RATE_LIMIT_SALT`: Long random value used to hash client addresses for creation limits.
- `GOOGLE_MAPS_API_KEY`: Restricted browser key for the enabled Google Maps Platform products.
- `GOOGLE_MAP_ID`: Google cloud map ID for Advanced Markers.
- `PORT`: Web port. The default is `3000`.

Optional server-only routing settings:

- `MOTIS_URL`: MOTIS base URL. When this value is absent, Google supplies every route.
- `MOTIS_TIMEOUT_MS`: One shared MOTIS batch deadline in milliseconds. The default is `5000` and the maximum is `60000`.

Do not add these settings to browser public configuration. The PaceNotes server sends only bounded, validated Japan public transport requests to MOTIS.

## Optional sign-in

To keep link-only editing, leave all `PACENOTES_AUTH_*` and `PACENOTES_OIDC_*` settings unset. To require sign-in before editing, register one confidential web client with your OpenID Connect provider. Register the exact callback `https://YOUR-HOST/auth/callback`. Set these four values on the web process:

| Setting | Value |
| --- | --- |
| `PACENOTES_AUTH_ORIGIN` | The public PaceNotes origin, without a path |
| `PACENOTES_OIDC_ISSUER` | The provider's issuer URL |
| `PACENOTES_OIDC_CLIENT_ID` | The registered client ID |
| `PACENOTES_OIDC_CLIENT_SECRET` | The registered client secret |

Use HTTPS outside loopback development. Both Compose files pass the settings to the web process. Keep the client secret out of browser settings and logs. An incomplete configuration prevents startup. A provider outage does not restore anonymous editing.

By default, any account accepted by the issuer can sign in. To restrict admission, set `PACENOTES_OIDC_CLAIM` and `PACENOTES_OIDC_CLAIM_VALUE` together. The signed claim must equal that string or contain it as an array entry. Accounts use the issuer and subject, not email. A fresh provider sign-in is required at least every 30 days for continued credential use.

Back up PostgreSQL, apply the included migrations, and restart all web processes with the same settings. Existing trips default to private in sign-in mode. A signed-in editor with the URL can enable anonymous itinerary viewing in the planner. Disabling sign-in restores link-only editing for **all** trips, including trips previously marked private. Do not use that as an outage workaround.

## Optional external API and MCP

Set `PACENOTES_EXTERNAL_ENABLED=true` to enable `/api/v1/rpc`, `/api/v1/events`, `/api/v1/ws`, `/api/v1/openrpc.json`, and `/mcp/v1/*`. The default is `false`. This switch does not enable browser sign-in. With OpenID Connect configured, route `/.well-known/*`, `/oauth/*`, and `/auth/*` to the same public origin. Clients use browser OAuth or an API key from `/auth/account`. The API and MCP cannot delete a trip. Use HTTPS and keep request paths, headers, and query strings out of access logs.

For place search and trip creation without an explicit IANA time zone, set `GOOGLE_MAPS_SERVER_API_KEY`. Create a separate server key in the Google Cloud project. Restrict it to Places API (New). If the server has a fixed public egress address, restrict the key to that address too. Do not put this key in browser configuration. A Place Details request for `timeZone.id` uses a paid Pro SKU. Set Places project quotas and billing alerts. A trip creation call with an explicit valid `timeZone` does not need this provider lookup.

Set `PACENOTES_EXTERNAL_ALLOWED_ORIGINS` to a comma-separated list of exact browser origins that can use MCP or the JSON-RPC WebSocket. A server client without an Origin can connect. HTTP JSON-RPC and SSE allow cross-origin browser requests, so keep trip IDs private. Do not use a wildcard in this list.

These optional values set requests per minute. The defaults apply when a value is absent:

| Setting | Default |
| --- | ---: |
| `PACENOTES_EXTERNAL_CLIENT_RPM` | 120 |
| `PACENOTES_EXTERNAL_TRIP_RPM` | 240 |
| `PACENOTES_EXTERNAL_SEARCH_CLIENT_RPM` | 30 |
| `PACENOTES_EXTERNAL_SEARCH_TRIP_RPM` | 60 |

Each value must be a positive integer. The separate trip creation limit stays at 10 per client address per hour. Google project quotas are still needed for paid calls. Add the external settings to `.env` for either Compose file. Both files pass them to the web process. `FRANKFURTER_URL` selects the existing server-only exchange-rate endpoint; it defaults to `https://api.frankfurter.dev`.

Route HTTP and WebSocket upgrades for `/api/v1/ws` and `/sync` to the same web process. Route `/api/v1/*` and `/mcp/v1/*` to that process too. Read [external API and MCP](external-api.md) before you expose these paths.

## Create the required values

Only `GOOGLE_MAPS_API_KEY` comes from Google as a credential. `GOOGLE_MAP_ID` is a public identifier. Create `RATE_LIMIT_SALT` locally. Obtain the production `DATABASE_URL` from the PostgreSQL operator. Set `PORT` from the deployment address.

### 1. Create the local environment file

If `.env` does not exist, run:

```sh
cp .env.example .env
```

Generate the rate-limit salt:

```sh
openssl rand -hex 32
```

Copy the output to `RATE_LIMIT_SALT` in `.env`. Use a different value in production. Keep this value and `DATABASE_URL` in the deployment secret store.

### 2. Create the Google Cloud project

1. Open [Google Maps Platform](https://console.cloud.google.com/google/maps-apis/start).
2. Create or select a Google Cloud project.
3. Link a billing account. Google requires billing for the production Maps JavaScript API, Routes API, Directions API (Legacy), Places API (New), and Places UI Kit.
4. Use separate projects for development and production.

### 3. Enable the Google interfaces

Enable these five interfaces in the selected project:

1. [Maps JavaScript API](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)
2. [Routes API](https://console.cloud.google.com/apis/library/routes.googleapis.com)
3. [Directions API (Legacy)](https://console.cloud.google.com/apis/library/directions-backend.googleapis.com)
4. [Places API (New)](https://console.cloud.google.com/apis/library/places-backend.googleapis.com)
5. [Places UI Kit](https://console.cloud.google.com/apis/library/placewidgets.googleapis.com)

PaceNotes uses the Maps JavaScript `maps`, `marker`, `places`, and `routes` libraries. The Place class and new autocomplete need Places API (New). Place details need Places UI Kit. Route computation needs Routes API. When Routes API returns no transit route, PaceNotes tries the Directions service, which needs Directions API (Legacy).

### 4. Create and restrict the browser key

1. Open [Google Maps Platform credentials](https://console.cloud.google.com/project/_/google/maps-apis/credentials).
2. Select **Create credentials**, then **API key**.
3. Edit the new key.
4. Under **Application restrictions**, select **Websites**.
5. For development, add `http://localhost:3000/*` and `http://127.0.0.1:3000/*`.
6. For production, add only the exact HTTPS site, such as `https://trips.example.com/*`.
7. Under **API restrictions**, select **Restrict key**.
8. Select Maps JavaScript API, Routes API, Directions API (Legacy), Places API (New), and Places UI Kit.
9. Save the key and copy it to `GOOGLE_MAPS_API_KEY`.

The browser key is visible to browser users. The website and interface restrictions control its use. Do not reuse it for server requests.

### 5. Create the map ID

1. Open [Google Maps Management](https://console.cloud.google.com/google/maps-apis/studio/maps).
2. Select **Create map ID**.
3. Enter a name such as `PaceNotes web`.
4. Select **JavaScript** and **Vector**.
5. Save the map ID.
6. Copy the ID to `GOOGLE_MAP_ID`.

Google requires a map ID for Advanced Markers. A map ID is not a secret.

### 6. Set the deployment address

Set the remaining values:

```dotenv
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DATABASE
PORT=3000
```

HTTP and WebSocket traffic use the same origin and port. Browsers connect to `/sync` with `ws://` locally and `wss://` through production TLS.

### 7. Add cost controls and test the setup

1. Create a [Cloud Billing budget and alert](https://cloud.google.com/billing/docs/how-to/budgets).
2. Review the quotas for Maps JavaScript API, Routes API, Directions API (Legacy), Places API (New), and Places UI Kit.
3. Run `docker compose config --quiet` to check the environment.
4. Run `docker compose up -d`.
5. Open the app and confirm that place search, place details, the map, markers, and route legs load.
6. Check `/health/ready`, `/health/live`, and `/health/providers`.

Google setup references:

- [Maps JavaScript API setup](https://developers.google.com/maps/documentation/javascript/get-api-key)
- [Routes Library setup](https://developers.google.com/maps/documentation/javascript/routes/start)
- [Directions Service setup](https://developers.google.com/maps/documentation/javascript/legacy/directions)
- [Places UI Kit setup](https://developers.google.com/maps/documentation/javascript/places-ui-kit/get-started)
- [Map ID setup](https://developers.google.com/maps/documentation/javascript/map-ids/get-map-id)
- [API key security](https://developers.google.com/maps/api-security-best-practices)

## Optional MOTIS routing

Review [the route data sources](routes.md) before you enable MOTIS.

The optional Compose profile uses the public `ghcr.io/george-miao/pacenotes-motis:latest` image and keeps port 8080 on the private Compose network. Add these values to `.env`:

```dotenv
MOTIS_URL=http://motis:8080
MOTIS_TIMEOUT_MS=5000
```

Start the profile:

```sh
docker compose --profile motis up -d
```

PaceNotes will start normally even when MOTIS is unavailable, by simply falling back to Google.

## One-host stack

Run:

```sh
docker compose up -d
```

The stack starts PostgreSQL and waits for it to become healthy. The web service applies database migrations before it serves HTTP and `/sync` WebSocket traffic on port 3000. Readiness includes a database query. Liveness only confirms that the web process can answer.

Use a reverse proxy with TLS. Route normal requests and WebSocket upgrades for `/sync` to port 3000. Keep PostgreSQL private.

## Outbound HTTPS certificates

The published Nix image uses the NSS 3.131.1 CA bundle and excludes the Comodo AAA Services root. Local Docker builds install Debian CA certificates and exclude the eMudhra G3 and Comodo AAA roots. Both images use their system CA bundle instead of Node's older built-in roots. Rebuild or pull the new image and replace the web container to apply the change. If a proxy signs outbound HTTPS requests with a private CA, get its root certificate from the network operator. Add a local `compose.override.yaml` next to `compose.yaml`:

```yaml
services:
  web:
    environment:
      NODE_EXTRA_CA_CERTS: /run/certs/egress-ca.pem
    volumes:
      - /path/to/egress-ca.pem:/run/certs/egress-ca.pem:ro
```

Replace the host path with the path to the PEM file. Restart the web service so Node reads the file. Keep TLS certificate checks enabled.

## Backups

Back up PostgreSQL with a tool that supports PostgreSQL 18. Test restore steps on a separate database.

The supported upgrade flow is:

1. Back up PostgreSQL.
2. Pull or build the new PaceNotes image.
3. Replace the web process. The new process applies database migrations before it starts serving traffic.
4. Check `/health/ready` and `/health/live`.

## Provider configuration

Use separate development and production provider projects. Restrict the Google browser key by exact production origins and required interfaces. Configure quota alerts and billing limits.

PaceNotes stores only Google Place IDs. Google names, addresses, coordinates, reviews, and photos stay in memory and render only on allowed Google map and Places UI Kit surfaces.
