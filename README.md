# NiceHunch

**Evidence-backed business lead research.** Describe who you want to reach, inspect where each contact was published, and build a shortlist you can export or read from an MCP client.

[Quick start](#quick-start) · [Coverage](#coverage) · [Configuration](#configuration) · [Verification](#verification)

## Quick start

Requires **Node.js 24** and **pnpm 11.25.0**. The preview uses SQLite and runs the UI and API in one process. Discovery of proposals published as PDFs uses Poppler’s `pdftotext` on the server PATH.

```sh
pnpm install --frozen-lockfile
pnpm build
node apps/server/dist/index.js
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) and try **Cafés in Manchester**. Open a result’s source, save the business, add a note, and export a CSV from Leads. For a live query, try **Find 20 dental clinics in Sydney with a public email** on a backend with outbound HTTPS and DNS.

For a service-qualified live search, try **Find 10 Sydney dental clinics that offer implants with a public email**. Open a result to inspect the clinic page listing the service and the page publishing its email. The pilot checks explicit implant service links on clinic homepages and shows the number found against the requested count. It can miss clinics that describe the service elsewhere.

Use **Research → Set up workspace** to choose Clients, Projects, Grants & donations, or Sponsors. Presets work without a model key. A written brief becomes editable fields before the user searches once or saves it as a workspace goal.

## Coverage

| Workflow                           | What works today                                                                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Catalog search                     | Search installed business listings by supported category, city, and contact type. Most records are in Manchester, with smaller Sydney and Manila selections.                                                       |
| Live discovery                     | Find Sydney-area dental clinics through OpenStreetMap, check listed websites for published clinic-domain emails, and retain the exact page and timestamp. Coverage depends on the directory and site availability. |
| Saved leads                        | Keep a shortlist with evidence, notes, manual status changes, filters, and CSV export.                                                                                                                             |
| Watchlists                         | Save search criteria and refresh manually. A partial live refresh preserves the previous snapshot.                                                                                                                 |
| Reports                            | The Acme Growth demo displays sample figures. Switch to **My workspace** to inspect recorded activity.                                                                                                             |
| Ask NiceHunch                      | Ask bounded questions about lead evidence and published contacts in the current view.                                                                                                                              |
| MCP                                | Create or rotate a seven-day bearer key in **Connections**. A compatible client can call `read_saved_leads` at `/mcp`. The tool returns up to 50 saved leads.                                                      |
| Projects, grants, and sponsorships | Save a workspace brief. Discovery for these goals remains planned.                                                                                                                                                 |

The live pilot can establish that a business published an email. Inbox deliverability and buying intent remain unverified. The preview has anonymous browser workspaces and manual outreach statuses. Managed sign-in, team roles, connected outreach, scheduled refresh, and paid billing remain outside its current scope. Directory data includes [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Configuration

Set these variables in the backend environment before starting the server.

| Variable                                   | Purpose                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                     | Loopback server port. Defaults to `4173`.                                                                                                |
| `BRIEFAVANE_DB`                            | SQLite path. Defaults to `briefavane-preview.sqlite`. Use a persistent path for retained workspaces.                                     |
| `BRIEFAVANE_SESSION_KEY`                   | Stable signing secret so existing browser sessions survive server restarts.                                                              |
| `BRIEFAVANE_HTTPS=1`                       | Mark session cookies Secure when serving through HTTPS.                                                                                  |
| `BRIEFAVANE_GEMINI_KEY`                    | Optional Gemini 3.1 Flash-Lite onboarding parser. The editable local flow is available without a key and on provider failure.            |
| `BRIEFAVANE_AI_KEY`, `BRIEFAVANE_AI_MODEL` | Optional OpenAI intent classification for Ask NiceHunch. Answers come from saved source evidence.                                        |
| `BRIEFAVANE_PROXY_TRANSPORT=curl`          | Use system curl for fixed directory endpoints behind a managed proxy.                                                                    |
| `BRIEFAVANE_TRUSTED_WEB_ORIGINS`           | Comma-separated exact HTTPS origins approved for the managed proxy. Other publisher sites use direct, validated public IPv4 connections. |

Keep provider keys on the server. Onboarding sends the submitted brief to Gemini only when the optional provider is enabled. For an HTTPS demo, run NiceHunch with `BRIEFAVANE_HTTPS=1` behind your proxy or tunnel.

## Repository map

| Path              | Responsibility                                                                   |
| ----------------- | -------------------------------------------------------------------------------- |
| `apps/web`        | React and Vite search, onboarding, evidence, shortlist, reports, and connections |
| `apps/server`     | Fastify API, discovery, SQLite persistence, sessions, and MCP                    |
| `packages/core`   | Shared goal types and search routing rules                                       |
| `packages/config` | Shared configuration                                                             |
| `e2e`, `tests`    | Playwright and running-server verification                                       |

## Verification

Run the same deterministic checks as CI before pushing.

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
```

CI also starts the built server and runs these workflows against it. To reproduce them locally, leave the server running in a separate terminal.

```sh
node tests/briefavane-api.mjs
node tests/briefavane-smoke.mjs
node tests/workspace-setup.mjs
```

Run `node tests/live-search.mjs` separately to verify real directory and publisher access. The live check requires outbound network access and depends on external services and current publisher coverage.
