# BM/VIA desktop P0 + P2 — source audit

HEAD checked: `7431f55`. Scope: desktop registry pagination, sync publication and cache isolation only.
Existing dirty extension/backend/ExtensionProvisioner/.vibe/obj/plan files preserved; web owned by another worker. No central docs changed.

- Actual API: `/api/v1/personal-account-references`, `/business-managers` (`routers/references.py` factory) and `/ad-accounts` (`routers/ad_accounts.py`), authenticated membership scope. Envelope: `items/page/page_size/total/total_pages`; `schemas/common.py` returns zero total_pages for an empty registry. Size limit 200.
- Both services use `services/base.py::apply_sort`: default updated_at descending, ID ascending tie-break. Client preserves this ordering without inventing sort options. `/auth/me` supplies user `id` and `workspace.id`; email alone is insufficient.
- Existing list signatures now collect every page. DTO metadata missing on wire defaults to -1 (items missing remains null), so malformed envelopes fail closed. Aggregate page/page_size are 0; total_pages retains source count.
- Each collection: max 100 pages / 20,000 rows, 35 seconds total, caller cancellation propagated. Echo/size/totals/counts/unique nonempty IDs validated before publication. No dedupe or truncated success. Request host/token pinned; refresh changing token aborts the cycle before retry with another identity.
- Sync stages all three core registries; identity/config/API context and cancellation checked before applying/saving. Same-scope complete state survives failed pages/cancellation. Changed backend/token/email or returned identity clears old display; first failure cannot hydrate another workspace. Optional health/readiness/alerts fallback behavior remains P3.
- Cache version 2 binds exact backend base URL (trimmed trailing slash), user ID, workspace ID and matching cached identity. Legacy/foreign scope rejected, no JWT metadata. Startup waits for authenticated identity before cache fallback. File remains cloud_snapshot.dpapi; encrypted bytes flush to same-directory unique temp then overwrite rename; temp cleaned. No deletion/migration of old cache.

Validation: **NOT RUN** — user prohibits target execution without supplied active OS sandbox guidance. No dotnet/npm/build/test/network/DB/provider calls or deployment. `git diff --check` is the static whitespace check; source review only, no runtime green claim.

Authored portable `RegistryPaginationContracts`: **31 cases**, linked to the actual production helper and scope predicate: 0/200/201/401/20,000 rows, cap, echo/size/negative total/pages/drift, duplicates, missing/null IDs/items, early/short terminal page, page failure, missing metadata, context changes, cancellation, exact/legacy/foreign cache scope. Windows CI invokes the new project. Existing DPAPI self-test fixtures updated to scoped cache API; not executed.

Limits: request pagination is not server snapshot isolation; concurrent mutation with unchanged totals and unique IDs can evade detection. Retry is manual/next sync, never unbounded. No API/backend/schema change. Cache DPAPI/atomic rename, WPF publication and CI compilation still require Windows execution; helper contracts do not certify these runtime paths. No offline cold-start hydration without fresh verified identity (fail closed).
