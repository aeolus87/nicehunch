# Briefavane

Standalone B2B lead research workspace. Built on the Aeokit monorepo with React, Vite, Fastify and TypeScript. The preview uses Node's embedded SQLite so it can run with one process and no database service.

## Run

Use Node 24 and pnpm. From this directory:

```sh
pnpm install --frozen-lockfile
pnpm build
node apps/server/dist/index.js
```

Open http://127.0.0.1:4173. For a Quick Tunnel on a host with Cloudflare egress, run the server with `BRIEFAVANE_HTTPS=1`, then use `cloudflared tunnel --url http://127.0.0.1:4173`. Each browser session gets its own preview workspace. Configure a strong `BRIEFAVANE_SESSION_KEY` to preserve session access across restarts, and `BRIEFAVANE_DB` to set the SQLite file location.

## Try it

- Search for **Cafés in Manchester** or **Dental clinics in Sydney with public email**.
- Open a result and inspect its source. Save a shortlist, write a note, update status, or export filtered rows.
- Save a search as a watchlist and compare a manual rerun against the installed catalog.
- Open Reports for the Acme Growth sample. Use the sidebar workspace switch to see actual search and lead activity. The preview does not charge credits.
- Open Connections to issue a seven-day, read-only MCP bearer key. The JSON-RPC endpoint is `/mcp` and the tool is `read_saved_leads`. Recreating a key invalidates the previous key. The tested path is protocol-level access, not real Claude or Codex sign-in.

Catalog mode matches supported categories and contact criteria against a finite installed catalog. Manchester includes around 440 central-area map points in several categories and Manchester, Sydney, and Manila include a small set of source-reviewed dental locations. Coverage is uneven. OpenStreetMap contributors are credited in Results. Map records came from a central Manchester map extract and are subject to [ODbL terms](https://www.openstreetmap.org/copyright). The original map edit timestamp is shown as such. Curated website evidence includes direct publication links.

Ask Briefavane uses a bounded local interpreter by default. To enable optional OpenAI intent classification, supply server-side `BRIEFAVANE_AI_KEY` and `BRIEFAVANE_AI_MODEL`. Answers always use stored rows and source evidence. There is no provider key in this project. Only test the optional provider flow with an authorized key.

## Live discovery pilot

Enter **Find 20 dental clinics in Sydney with a public email**. Auto source routes this supported request to live discovery. Other categories and markets continue to use the labeled installed catalog. Choose **Live · Sydney dental email** to require a live search and get an explicit error for unsupported criteria.

The server looks up named dental practices in an OpenStreetMap bounding box through Overpass. If the directory is unavailable, it tries three small map extracts covering parts of Chatswood, Sydney CBD and Bondi Junction. The results identify the geographic scope used. Coverage depends on the directory and on which businesses publish a website. The server examines at most 20 distinct site/name pairs, with at most three concurrent checks. It checks publisher robots rules, matches the clinic name on the home page, and looks for published email on the home page or a same-origin contact link. The pilot accepts only emails on the clinic website’s domain. This excludes third-party mailboxes and catches mismatches in published links. Email delivery and buying intent are untested.

The result distinguishes clinic listings screened, listed websites, attempted checks, unavailable checks and returned matches. Requests for the same pilot share one in-flight scan and a 15-minute memory cache. Each returned email includes its evidence URL, retrieval timestamp and directory link. These fields persist on save and are available to CSV, the scoped assistant and read-only MCP. A partial watchlist refresh preserves its previous snapshot.

The default server uses Node HTTPS and needs public Internet access and DNS. For a managed proxy, set `BRIEFAVANE_PROXY_TRANSPORT=curl` to use a system curl (8.x recommended) for fixed directory URLs. For individual reviewed website origins that must also use the managed proxy, set `BRIEFAVANE_TRUSTED_WEB_ORIGINS` to a comma-separated list of exact HTTPS origins. Leave that list empty on a normal outbound host. Other websites use direct, validated public IPv4 connections. No AI key or commercial search key is needed.

## Project boundaries

- `apps/web/src/features` contains the Search Sheet, result evidence, assistant, reports and MCP connections.
- `apps/server/src/users` contains session and workspace persistence. Search rules live in `searches`, public inventory and shortlist routes in `leads`, and the MCP endpoints in `connections`.
- `tests/briefavane-api.mjs` checks the actual running HTTP API.
- `tests/briefavane-smoke.mjs` checks browser navigation, search, evidence, notes, CSV, reports, mobile viewport sizing and isolated browser sessions.

Run the smoke tests while a local server is running:

```sh
node tests/briefavane-api.mjs
pnpm exec playwright install chromium
node tests/briefavane-smoke.mjs
```

The preview uses signed cookies, workspace-keyed persistence, cross-site request checks, and revocable hashed bearer grants. Managed sign-in, Postgres tenant isolation, arbitrary website crawling, connected outreach sends, billing, and scheduled jobs are outside this build. Keep production/private customer data out of the preview.

To exercise real directory and website access, start the server and run `node tests/live-search.mjs`. This independent check prints the evidence returned on that run and fails if it finds zero qualified leads. External-site availability and result counts can change. Routine unit and preview smoke tests remain independent of this live check.

## Workspace onboarding

Open **Set up workspace** on Chat. Choose a preset for a manual setup, or describe the goal and select **Review brief**. Confirm the goal, target organizations, market, offer, preferences and contact requirement. **Search once** uses only the displayed query. **Save workspace goal** stores the brief in this browser workspace. Reopen it to edit or remove it. Client searches can use the catalog or Sydney live pilot. Project, sponsor and grant goals can be saved for later.

To enable hosted interpretation, set `BRIEFAVANE_GEMINI_KEY` as a server environment secret and restart the backend. Only the submitted brief is sent to Gemini 3.1 Flash-Lite. Manual presets and field edits make no model request. Without a key or on a timeout, invalid response, or quota limit, the form uses an editable local draft. Coordinate free-tier data handling with the workspace owner before enabling the provider for confidential briefs.
