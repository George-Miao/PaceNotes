# PaceNotes repository guide

## Project structure

- `app/` is the only JavaScript package. It contains the React 19 and TanStack Start application.
- `app/src/routes/` contains page routes, server routes, and route loaders.
- `app/src/components/` groups related components in domain subdirectories.
- `app/src/features/trip/` owns trip types, validation, date rules, and server functions.
- `app/src/features/collaboration/` owns the Yjs document interface and React synchronization hook.
- `app/src/sync/` and `app/server/routes/sync.ts` own Hocuspocus collaboration on the web port.
- `app/src/db/` and `app/drizzle/` own the PostgreSQL schema and migrations.
- `app/src/features/google/` owns Google place search, transient place fields, map display, and route computation.
- `flake.nix` owns development dependencies, the reproducible application build, and the Linux image build.
- `compose.yaml` runs published application and MOTIS images with PostgreSQL. `compose.dev.yaml` builds the application from local files and uses the published MOTIS image.

## Product contract

- The MVP builds a fixed-date day itinerary for up to 30 days, 500 places, and 10 editors.
- Without configured sign-in, the trip URL grants view, edit, share, and delete access. With sign-in configured, follow the web, anonymous itinerary, and external credential rules in `docs/security.md`.
- There are no trip roles, memberships, discovery, offline editing contract, or public trip index.
- Trip pages must use `noindex` and `no-referrer` policies.
- Places to visit and unscheduled items stay in the planning inbox until an editor assigns a day.
- Item times use the trip IANA time zone. Reject daylight-saving gaps. Ask the editor to resolve duplicated times.
- Only the first or last day can be deleted. Its items move to the inbox. Items on other days keep their day assignments.
- Local undo covers this editor's current session. It must not undo another editor's work or a hard trip deletion.

## Data and provider rules

- Yjs is the source of truth for live trip content. Do not copy the trip into another client state store.
- PostgreSQL is the durable store.
- Hocuspocus runs inside the Nitro web process on `/sync`. TanStack server functions remain request-response interfaces.
- Google Maps Platform supplies place search, transient place fields, the map, and default route legs.
- When `MOTIS_URL` is configured, transient coordinates and country codes may be sent to MOTIS.
- Restrict the Google browser key by exact origin and interface. Never commit a key.
- Logs must not include full trip URLs, query text, coordinates, notes, provider parameters, or secret values.

## Interface and design rules

- Use deep modules. Keep Yjs details behind `features/collaboration/document.ts`.
- Split oversized component files at coherent state or behavior seams. Do not add thin wrappers only to reduce line count.
- Use Base UI (`@base-ui/react`) for interactive React menus, selects, and dialogs. Reuse the shared controls and style them with project CSS. Use native HTML on account and consent pages. Submit key changes with fetch. Keep consent pages script-free.
- Use small radii, crisp borders, dense neutral surfaces, quiet blue accents, and white text on primary blue controls.
- Light and dark modes follow the system. Keep WCAG 2.2 AA contrast and visible keyboard focus.
- Desktop uses a resizable itinerary and map split. Mobile uses a draggable bottom sheet. Keep Map, List, and Split modes.
- Timed itinerary entries show time first, then a type icon, title, optional status, and details. Transport legs are grey and borderless between bordered entry cards.
- Use Iconify Lucide icons for actions and item types. Give icon-only controls an accessible name.
- Empty states use a centered icon and short text. Do not use long instructional copy.
- All user-visible UI text, including labels, placeholders, errors, and accessible names, must use i18n through `useTripText()` or `createTripText()`. Add each key and its translations for all supported languages in `app/src/features/trip/language.tsx`. Do not hard-code UI text in components.
- In forms, never put a border around a subsection or fieldset. Use spacing and a plain label or legend instead. Borders belong on controls and the outer dialog.

## Development commands

Run all commands from the repository root unless stated otherwise.

- `direnv allow` enters the pinned Nix shell.
- `nix develop` opens the Node.js 24, pnpm 11, PostgreSQL 18, and Docker Compose shell.
- `pnpm --dir app install` installs application dependencies.
- `pnpm --dir app dev` starts the web development server.
- `pnpm --dir app db:migrate` applies database migrations.
- `pnpm --dir app typecheck` checks TypeScript.
- `pnpm --dir app lint` checks formatting and lint rules.
- `pnpm --dir app test` runs focused unit and CRDT tests.
- `pnpm --dir app test:e2e` runs browser and accessibility checks against running services.
- `pnpm --dir app build` builds the web, collaboration, migration, and PWA outputs.
- `nix flake check` runs the release checks.
- `nix build .#docker` builds the Linux image on Linux.
- `docker compose -f compose.dev.yaml up --build` runs the complete local stack.

## Change rules

- Use TypeScript strict mode. Keep `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` enabled.
- Use Zod at network and persistence seams. Use typed results and explicit error states.
- Use CSS modules for new isolated surfaces. Global CSS contains only shared tokens, controls, and the approved application layout.
- Add a test only for a new observable contract or a plausible regression.
- Use real PostgreSQL and Hocuspocus for browser collaboration checks. Do not mock the live data path.
- Do not call external Google test services in normal CI.
- Keep dependencies exact and small. Use native browser behavior before adding a package.
- Keep initial compressed JavaScript below 150 KiB and the planner route below 250 KiB before the lazy map chunk.
- Use Conventional Commits. Do not add a commit description or co-author line.
