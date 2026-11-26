# NiceHunch release runbook

Deploy one long-running Node 24 service behind an HTTPS reverse proxy. The API and built web assets share one origin. The watchlist and reply workers run inside the service. Give SQLite a persistent local filesystem with working file locks. Configure automatic restart and route the proxy to the loopback port. The development Postgres compose service does not store NiceHunch workspaces.

## Build and configure

Run the repository’s frozen pnpm install, lint, typecheck, build, unit tests and browser acceptance workflow from the release revision. Start with `node apps/server/dist/index.js`. Supply these settings through the host’s secret store.

| Setting                | Production value                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| NODE_ENV               | production                                                                                                                              |
| PORT                   | Loopback port behind the proxy                                                                                                          |
| BRIEFAVANE_DB          | Absolute path on the persistent volume                                                                                                  |
| BRIEFAVANE_SESSION_KEY | Stable random secret with at least 32 characters. Back up separately. Changing it prevents decryption of existing provider credentials. |
| BRIEFAVANE_INVITE      | Private signup code for the pilot. Remove when opening registration.                                                                    |

Production requires sign-in. Existing preview users can claim their workspace by registering from the browser that owns its signed cookie. Preserve the original session key and database during migration. Save the one-time recovery key in a password manager. Verify the account opens the same data from a second browser before retiring the preview.

## Backup and restore

Schedule `node ops/snapshot.mjs "$BRIEFAVANE_DB" "/private-backups/briefavane-$(date -u +%Y%m%dT%H%M%SZ).sqlite"` daily and before deployment. The command creates a consistent snapshot, checks integrity and refuses to replace an existing file. Copy backups encrypted to a separate host and monitor the last successful backup. Test restoration monthly.

Restore to a **new path** on an isolated host. Copy the snapshot and provision the matching encryption secret. Block outbound email and discovery while inspecting restored data. Compare workspace, lead, watchlist and draft counts, sign in with a test account and compare a saved lead’s source. Reconcile mail accepted by the provider since the snapshot before enabling sends. For a live cutover, stop the old worker first, point the service to the new path, then start it and verify health. Keep the previous database available for rollback.

## Launch evidence

- HTTPS is valid and the public health endpoint returns 200. Anonymous workspace API requests return 401.
- The host restarts the process after termination. An overdue test watchlist runs once, and the following due date stays on schedule.
- A team-controlled address receives exactly one approved draft. Check the receiving provider, opt-out, bounce and ambiguous-delivery paths before accepting customer campaigns.
- Document the time and scope of the latest discovery benchmark. Record partial coverage separately from zero verified leads.
- Retain the release revision, test output, backup location, restoration result and operator contact. Keep signup invite-only until the launch gates pass.

Have the host monitor run `node ops/check-worker.mjs "$BRIEFAVANE_DB" "$LATEST_SNAPSHOT"` every five minutes and notify the release owner on failure. It flags due jobs delayed over 90 minutes and a snapshot older than 26 hours. Monitor the external HTTPS health URL independently to catch a stopped host. Run `node tests/release-restore.mjs` after a build for a repeatable synthetic restore drill.

## Low-cost Cloudflare pilot

Use a new named Cloudflare Tunnel and a dedicated hostname on an existing Free-plan zone. Run the application and its SQLite volume on an always-on origin. Map only that hostname to the dedicated production loopback port. Keep a separate database, service user, data directory and credentials for the pilot. A MacBook preview or an unrelated Pages project should not be the tunnel origin. A persistent Mac mini is an option after its owner confirms the machine and hostname.

On macOS, supervise the app and tunnel as boot services under dedicated least-privilege users. Verify both survive logout and a host restart. Put backup copies off the machine, test restoration and alert the operator if the machine goes offline. The tunnel covers ingress. Origin power, network, storage, backups, search usage and provider email usage are separate costs. [Cloudflare Tunnel documentation](https://developers.cloudflare.com/tunnel/)

For a move from localhost to a public domain, browser cookies are origin-scoped. Claim your old workspace under Connections → Workspace account **before** the final backup. Restore that database and its encryption key, then sign in at the new hostname. Registering a fresh username at the public hostname creates a separate workspace.
