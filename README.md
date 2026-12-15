<h1 align="center">
  <img src="assets/pacenotes-stacked.svg" alt="PaceNotes" width="224">
</h1>

PaceNotes is an open source web itinerary planner for real-time collaborative fixed-date trips. Editors can plan days, manage a planning inbox, view routes on a map, and track shared costs, balances, and payments in the Expenses tab.

PaceNotes supports two access modes:

- **Link-only mode (default):** The trip URL grants view, edit, share, and delete access with no sign-in required.
- **Sign-in mode (optional):** Operators can [require OpenID Connect sign-in](docs/deployment.md#optional-sign-in) for all edits, keep trips private by default with optional read-only anonymous itinerary viewing, and issue OAuth tokens or API keys for external clients.

![PaceNotes showing a day in Tokyo with six stops and their routes on the map](assets/pacenotes-trip.webp)

## Compare routes for the same trip

Open a day's add menu and select **Alternative**. For example, select the train and the morning visit for your first option. Keep the afternoon stops outside the alternative if everyone meets there. Add another option for a later train, or start with an empty option to skip the visit. You can include items from different days. Add a nested alternative if a decision applies to only one option.

- Select a different option to see its itinerary, calendar, and map. This does not change what other people see.
- Open **Compare routes** to see one column per option. Each column uses the saved selections for nested alternatives. Open **Compare routes** on a nested alternative to compare its options separately.
- Scroll sideways through the calendar. A stop at the same time on every route spans the columns. Its name and time stay in view as you scroll. Point to a column to highlight its route on the map. Use the eye to hide or show that route without changing the itinerary.
- Change a linked item's time or position to adjust only the displayed option. Its details, including booking information, are shared. Make a separate copy for a different booking.
- Use the check mark to select the route that opens with the trip link. In **Compare routes**, the check mark selects all options in that column, including nested options. People who already have the trip open can stay on their route or switch to yours.
- Expenses stay in one ledger. Switching routes does not change an expense date or add a second charge.
- If you enable **Public itinerary**, anyone with the link can see all options and their notes, not just the selected route.

## Start locally

1. Install Nix with flakes and direnv.
2. Copy `.env.example` to `.env`.
3. Set `RATE_LIMIT_SALT` to the output of `openssl rand -hex 32`.
4. Add a restricted Google browser key (`GOOGLE_MAPS_API_KEY`) and a Google map ID (`GOOGLE_MAP_ID`).
5. Run `direnv allow` to load the development tools and `.env`.

To run both services in Docker, run `docker compose -f compose.dev.yaml up --build`. Open `http://localhost:3000`.

Alternatively, run only PostgreSQL in Docker and start the web app on the host:

```sh
docker compose -f compose.dev.yaml up -d --wait db
pnpm --dir app install
pnpm --dir app db:migrate
pnpm --dir app dev
```

## Checks

Run checks from the repository root:

```sh
pnpm --dir app typecheck
pnpm --dir app lint
pnpm --dir app test
pnpm --dir app build
pnpm --dir app test:performance
nix flake check
```

To test MCP, build the app and set `DATABASE_URL` to a PostgreSQL 18 test database. Run `pnpm --dir app test:mcp`. The command downloads the pinned [MCP conformance suite](https://github.com/modelcontextprotocol/conformance) and runs the applicable checks for both protocol versions. It also tests PaceNotes tools and the stdio proxy on local servers. Each server uses a temporary database schema. No Google key is necessary.

Run `pnpm --dir app test:e2e` after the web process and PostgreSQL are ready. Run `pnpm --dir app test:performance` against the production web process on port 3000.

## Deployment

Copy `.env.example` to `.env` and set `GOOGLE_MAPS_API_KEY`, `GOOGLE_MAP_ID`, and a random `RATE_LIMIT_SALT`. The web process also requires PostgreSQL 18 via `DATABASE_URL`. See [deployment](docs/deployment.md) for file storage, key restrictions, TLS, backups, optional sign-in, and reverse-proxy configuration.

### Docker

Pull the published GHCR image and supply PostgreSQL 18 separately. Set `DATABASE_URL` in `.env` to an address the container can reach (not `127.0.0.1` on the host). The container applies database migrations before serving requests.

```sh
docker pull ghcr.io/george-miao/pacenotes:latest
docker run --env-file .env -p 3000:3000 -v media-data:/var/lib/pacenotes ghcr.io/george-miao/pacenotes:latest
```

### Docker Compose

For production, set `POSTGRES_PASSWORD` in `.env` to a new value from `openssl rand -hex 32`. Do not reuse `RATE_LIMIT_SALT`. Compose sets `DATABASE_URL` and keeps PostgreSQL on an internal network. If the database already exists, [change the database password](docs/deployment.md#existing-compose-volumes) before you start the web service.

Run the published application image with PostgreSQL:

```sh
docker compose up -d
```

Use [the development stack](#start-locally) only for local work. It uses a separate Compose project, local database credentials, and loopback ports.

To add the published MOTIS transit routing image, [set `MOTIS_URL` and enable the `motis` profile](docs/deployment.md#optional-motis-routing). Both Compose files start PostgreSQL and apply migrations before the web service accepts requests.

### Nix

Build the application and start it in the Nix development shell. Export required environment variables first (Nix does not load `.env`) and run PostgreSQL separately:

```sh
nix build .#default
nix develop --command sh -c 'cd result/lib/pacenotes && node .output/start.mjs'
```

### Nix Docker

On Linux, build and load the Nix container image. Set `DATABASE_URL` in `.env` to an address the container can reach:

```sh
nix build .#docker
docker load -i result
docker run --env-file .env -p 3000:3000 -v media-data:/var/lib/pacenotes pacenotes:nix
```

### Runtime and releases

All deployment methods serve HTTP and `/sync` WebSocket traffic on port `3000` by default.

- Pushes to `main` publish `main-SHA` and `latest-unstable` container tags.
- A matching `chore(release): vMAJOR.MINOR.PATCH` commit and tag publish the version tag and `latest`.
- CI runs on pushes to `main` and pull requests, not on tag pushes.

### Optional runtime settings

- **Sign-in:** `PACENOTES_AUTH_ORIGIN`, `PACENOTES_OIDC_ISSUER`, `PACENOTES_OIDC_CLIENT_ID`, and `PACENOTES_OIDC_CLIENT_SECRET`. For the optional `PACENOTES_OIDC_TOKEN_AUTH_METHOD` and admission rules, see [optional sign-in](docs/deployment.md#optional-sign-in).
- **Uploads:** Set `PACENOTES_UPLOADS_ENABLED=false` to block new images and attachments. Editors can still use existing files and select Google photos.
- **File storage:** `PACENOTES_MEDIA_DIR` to override the local storage root (defaults to `~/.pacenotes` on a host and `/var/lib/pacenotes` in containers); `PACENOTES_S3_BUCKET`, `PACENOTES_S3_REGION`, `PACENOTES_S3_ACCESS_KEY_ID`, `PACENOTES_S3_SECRET_ACCESS_KEY`, and optional `PACENOTES_S3_SESSION_TOKEN` and `PACENOTES_S3_ENDPOINT` for a private S3 bucket. See [Images and attachments](docs/deployment.md#images-and-attachments).
- **Routing and currency:** `MOTIS_URL` and `MOTIS_TIMEOUT_MS` for server-side routing; `FRANKFURTER_URL` for the exchange-rate endpoint (defaults to `https://api.frankfurter.dev`).
- **[Trip link previews](docs/deployment.md#trip-link-previews):** Public trip links show the trip title and dates. Set `PACENOTES_GOOGLE_MAP_PREVIEWS=true` to include a map.
- **[Google server key](docs/deployment.md#optional-server-key):** `GOOGLE_MAPS_SERVER_API_KEY` requires Places API (New) and Routes API. Add Maps Static API only for Google map previews.
- **External API and MCP:** `PACENOTES_EXTERNAL_ENABLED` for JSON-RPC v1 and MCP (defaults to `false`); `PACENOTES_EXTERNAL_ALLOWED_ORIGINS` for browser MCP and JSON-RPC WebSocket origins; `PACENOTES_EXTERNAL_CLIENT_RPM`, `PACENOTES_EXTERNAL_TRIP_RPM`, `PACENOTES_EXTERNAL_SEARCH_CLIENT_RPM`, and `PACENOTES_EXTERNAL_SEARCH_TRIP_RPM` for request limits.

## Contributing

Read [AGENTS.md](AGENTS.md) before making changes. It documents the repository layout, product invariants, Base UI and native HTML requirements, i18n rules (`app/src/features/trip/language.tsx` and `app/src/features/trip/translations/`), WCAG 2.2 AA accessibility rules, JavaScript bundle size budgets, and Conventional Commits rules.

## Documentation

- [Architecture](docs/architecture.md)
- [External API, MCP, and source SDKs](docs/external-api.md)
- [Deployment](docs/deployment.md)
- [Routing data and MOTIS](docs/routes.md)
- [Security](docs/security.md)
- [Contributor guide](AGENTS.md)
- [License](LICENSE)
