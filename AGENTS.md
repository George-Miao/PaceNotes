# PaceNotes repository guide

Contributor and agent reference for PaceNotes. Follow every rule below unless a more specific doc linked under **Reference docs** governs the area.

## Reference docs

Load the matching doc before changing its area:

- [docs/architecture.md](docs/architecture.md): runtime startup, PostgreSQL schema, entry media storage, Yjs/Hocuspocus sync, auth flow, external API/MCP internals, routing, and client bundle boundaries.
- [docs/security.md](docs/security.md): link-only vs. OIDC sign-in access rules, anonymous itinerary views, entry photo/file boundaries, external OAuth/API key scope, log redaction, and Google key restrictions.
- [docs/deployment.md](docs/deployment.md): environment variables, media storage, OIDC provider setup, Google Maps setup, Docker/Nix packaging, and reverse-proxy routing.
- [docs/external-api.md](docs/external-api.md): JSON-RPC v1, SSE/WebSocket events, MCP endpoints, `app/openrpc.json`, and source SDKs.
- [docs/routes.md](docs/routes.md): MOTIS server-side transit routing and Google routing fallback.

## Repository layout

- `app/` is the only JavaScript package (React 19 + TanStack Start + Nitro).
- `app/src/routes/` owns page routes, TanStack server routes, and loaders.
- `app/server/routes/` owns Nitro endpoints (`/sync`, `/media/*`, `/og/*`, `/api/*`, `/mcp`, `/auth/*`, `/oauth/*`, `/.well-known/*`).
- `app/src/components/` groups UI components by domain.
- `app/src/features/trip/` owns trip models, validation, date/time rules, UI text (`language.tsx` and `translations/`), and server functions.
- `app/src/features/collaboration/` owns the Yjs document interface (`document.ts`) and React sync hook (`use-trip-document.ts`).
- `app/src/features/expense/` owns tripmates, shared expenses, payments, balances, and currency conversion.
- `app/src/features/media/` owns private entry covers, file attachments, image validation, and local/S3 object storage.
- `app/src/features/auth/` owns OIDC sign-in, sessions, OAuth grants, API keys, and account/consent pages.
- `app/src/features/external/` owns the shared JSON-RPC/MCP server actions, idempotency, and event streams.
- `app/src/features/google/` and `app/src/features/routing/` own Google place search, transient place fields, map display, and Google/MOTIS route computation.
- `app/src/sync/` configures Hocuspocus inside the Nitro web process.
- `app/src/db/` and `app/drizzle/` own the PostgreSQL 18 schema and migrations.
- `flake.nix` owns the pinned dev shell, reproducible app build, and Linux Docker image build.
- `compose.yaml` runs the published app with PostgreSQL; `compose.dev.yaml` builds the app locally. The server manages optional MOTIS timetables under `app/src/features/routing/timetable/`.

## Product and access contract

- Build for fixed-date day itineraries up to 30 days, 500 places, and 10 editors, plus shared expense tracking.
- **Link-only mode (default, sign-in unconfigured):** the trip URL grants view, edit, share, and delete access.
- **Sign-in mode (OIDC configured):** editing, account management, anonymous-view toggles, and hard deletion require a signed-in browser session; trips default to private; editors may enable read-only anonymous itinerary views (all options, itinerary notes, and map only, excluding uploaded images, attachments, reservation details, tripmates, expenses, and the live Yjs document); external API/MCP calls require a PaceNotes OAuth token or API key. Follow [docs/security.md](docs/security.md) for all credential and access rules.
- Keep scope free of trip roles, memberships, discovery, an offline editing contract, or a public trip index.
- Emit `noindex` and `no-referrer` policies on trip pages.
- Keep unscheduled items and places to visit in the planning inbox until an editor assigns a day.
- Evaluate item times in the trip's IANA time zone: reject daylight-saving gaps, and ask the editor to disambiguate duplicated times.
- Allow deleting only the first or last day; move its items to the planning inbox and preserve day assignments on remaining days.
- Scope local undo to this editor's current session so it only reverts local edits, never another editor's work or a hard trip deletion.

## Data, sync, and provider invariants

- Treat Yjs as the single source of truth for live trip content; route all Yjs access through `app/src/features/collaboration/document.ts` without copying trip state into another client store.
- Treat PostgreSQL 18 as the durable store. Keep Hocuspocus on `/sync` inside the Nitro web process and use TanStack server functions for request-response interfaces.
- Store uploaded entry covers and attachments in private local or S3 storage (`app/src/features/media/`), indexed by `entry_files` in PostgreSQL and served through `/media/*` only to active trip editors; never copy Google photos into storage.
- Persist only Google Place IDs (and a photo index for chosen place photos); keep Google names, addresses, coordinates, reviews, photos, and route data transient in memory and approved Google surfaces.
- With `MOTIS_URL` or `MOTIS_DATA_DIR`, use MOTIS only for public transport between two places with the country code `JP`. Send MOTIS the coordinates of each place, not its country code. Do not store the coordinates.
- Restrict the Google browser key by exact origin and interface; keep all keys and secrets out of the repository.
- Keep logs free of full trip URLs, query text, coordinates, notes, filenames, upload contents, provider parameters, and secret values.

## UI, accessibility, and i18n

- Use only PaceNotes design system components for UI changes. If a component is missing or needs to change, add or update it in the design system and Storybook before using it in a view. In the final response, name each component added or changed and summarize the corresponding Storybook updates.
- Use Base UI (`@base-ui/react`) for interactive React menus, selects, and dialogs, reusing shared controls styled with project CSS. Use native HTML on account and consent pages, submit key changes with `fetch`, and keep consent pages script-free.
- Use CSS modules for new isolated surfaces; reserve global CSS for shared tokens, shared controls, and the approved layout.
- Maintain the visual language: small radii, crisp borders, dense neutral surfaces, and quiet blue accents. Follow the design system for button colors and states.
- Separate form subsections and fieldsets with spacing and a plain label or legend; place borders on controls and the outer dialog rather than around subsections.
- Follow system light and dark modes while preserving WCAG 2.2 AA contrast and visible keyboard focus.
- Keep the desktop resizable itinerary/map split, the mobile draggable bottom sheet, and Map, List, and Split modes.
- Format timed itinerary entries as time first, then type icon, title, optional status, and details. Render transport legs grey and borderless between bordered entry cards.
- Use Iconify Lucide icons for actions and item types, and provide an accessible name on every icon-only control.
- Keep UI text concise. Add explanations only when users need them to make a decision or complete a task.
- Keep empty states to a centered icon and short text.
- Translate every UI text key across all language files in `app/src/features/trip/translations/`. Use `useTripText()` or `createTripText()` for headings, labels, placeholders, messages, errors, tooltips, and accessible names in React, server-rendered HTML, and post-request updates.
- Give the saved UI language priority over the browser language, including on account and consent pages, and keep it separate from the trip language.

## Engineering standards, budgets, and commits

- Split large files into modules by responsibility, keeping related state and behavior together behind a small interface; do not add thin wrappers or split files only to meet a line count.
- Omit the directory name from the start of component and CSS filenames (for example, `alternatives/Manager.tsx` and `alternatives/Manager.module.css`).
- Keep TypeScript strict mode enabled with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- Validate every network and persistence boundary with Zod; return typed results and explicit error states.
- Keep dependencies exact and minimal; prefer native browser capabilities before adding a package.
- Respect compressed JavaScript size budgets (enforced by `pnpm --dir app build`): initial application shell below 150 KiB, planner route below 250 KiB before the lazy map chunk, and lazy map chunk below 50 KiB with the map kept behind its lazy boundary.
- Add tests only for new observable contracts or plausible regressions. Run browser collaboration checks against real PostgreSQL and Hocuspocus rather than mocking the live data path, and keep external Google test services out of normal CI.
- Add documentation only when the user asks for it or a behavior change makes existing documentation factually incorrect.
- After every change, check the local dev server. If none is running, start one and create a mock trip with enough detail to demonstrate the change. Otherwise, reuse the running server and verify that the mock trip shows the change correctly.
- When debugging or checking the UI in a visible browser, keep it open and reuse the same window and tabs. Do not close and relaunch it between checks or when finished.
- Use Conventional Commits with a subject line only (omit commit bodies and co-author lines).

## Development commands

Run all commands from the repository root:

- `direnv allow`: let direnv load the pinned Nix shell.
- `nix develop`: open a shell with Node.js 24, pnpm 11, PostgreSQL 18, and Docker Compose.
- `pnpm --dir app install`: install application dependencies.
- `pnpm --dir app db:migrate`: apply PostgreSQL migrations.
- `pnpm --dir app dev`: start the web development server.
- `pnpm --dir app typecheck`: check TypeScript.
- `pnpm --dir app lint`: check formatting and lint rules with Biome.
- `pnpm --dir app test`: run unit and CRDT tests.
- `pnpm --dir app test:e2e`: run browser and accessibility checks against running services.
- `pnpm --dir app build`: build the web app, collaboration service, migrations, and PWA. This also checks bundle sizes and the OpenRPC contract.
- `nix flake check`: run the release checks.
- `nix build .#docker`: build the container image on Linux.
- `docker compose -f compose.dev.yaml up --build`: run the full stack from this checkout.
