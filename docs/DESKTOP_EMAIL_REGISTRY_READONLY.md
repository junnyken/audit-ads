# Desktop Email Registry — masked read-only slice

Native WebView list reads only `GET /api/v1/email-registry?page=N&page_size=25&archived=exclude`.
Backend contract verified in router, ListOut schema, service listing, common Page schema and mask_email helper.
Server supports owner/admin workspace scope and buyer assigned membership scope; desktop deliberately supports only verified owner/admin. Buyer, dashboard and other roles are denied, not given wider scope.

Host checks verified session and /auth/me identity, workspace, role and email before and after each read. Token/backend/current identity must remain the same. Backend retains authorization and workspace scope. UUID replies are transient typed projections; no config, snapshot, cache or logging. Redirects are disabled. Requests are bounded to 512 characters, pages 1–1000, 25 rows/page; response buffer 64 KiB, HTTP timeout 20 seconds, UI timeout 60 seconds. Errors never forward server bodies.

Only masked address hint, UUID and allowlisted provider/kind/state, nullable dates and overdue flag reach UI. An unmasked/invalid hint becomes null (Chưa rõ). Unknown enum/date values are not guessed. UI labels Cloud source and local fetch time separately from row update time; failed reads never report zero records. Context changes abort listeners and discard the displayed list. No filters in this slice.

Not implemented: reveal address, PIN, create/edit, assignment, archive/history, reminder policy or full web Email Registry parity. No provider/network integration, live database, deployment or packaging was performed. Windows host/runtime verification remains for Windows CI; portable C# and UI tests cover only the bounded contracts described here.

Validation (repository root unless noted):
- `/home/coder/adsops-dotnet-sdk-wgHGxA/dotnet run --project desktop/tests/EmailRegistryContracts/EmailRegistryContracts.csproj` — PASS.
- In `desktop/DesktopUi`: `npm test -- --reporter=dot` — 5 files, 34 tests passed.
- In `desktop/DesktopUi`: `npm test -- src/test/desktop.emailRegistry.test.tsx --reporter=dot` — 2 tests passed, including next/previous page and stale context.
- In `desktop/DesktopUi`: `npm run typecheck` — exit 0.
- `git diff --check` — exit 0.
