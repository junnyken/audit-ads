# Groups: final static error review

- Scope: one pending release; no redeploy, commit, push, network, DB or target execution.
- Six production files reviewed: frontend `lib/groups.ts`, `pages/Groups.tsx`,
  `lib/api.ts`; backend `routers/groups.py`, `schemas/group_registry.py`,
  `services/group_registry.py`. Existing Groups tests were read/extended separately.
- Existing extension, pending-invite, desktop and Groups URL changes are preserved.

## Request and contracts

- List path: `/api/v1/groups?page=1&page_size=25&archived=exclude` initially.
- Actual request URL is runtime BASE + that path; deployed BASE is unknown.
- BASE uses string `window.__ADSOPS_API_BASE__` (including empty same-origin),
  then `VITE_API_BASE_URL`, then `http://localhost:8000`.
- Router GET is `""` under `/groups`; page >= 1, page_size 1..100,
  archived exactly `exclude|only|all`; allowed_query receives only those keys.
- Frontend expects `{items: Group[], total: number}`; no response adapter exists.
- Service filters Entry.workspace_id, applies archived filter, counts, orders by
  Entry.id, offsets/limits, then calls page_response(items, page, page_size, total).
- Exact page_response wire envelope is NOT independently verified: its shared
  implementation is outside the six-file review. No Page mismatch is asserted.
- Frontend role gate allows owner/admin only; missing user and other roles deny.
- Router uses imported PrivateRoute and Ctx; service listing calls lock(), which
  invokes EmailRegistryService(ctx, None).lock(write=False, admin=True, target=None)
  followed by require_target(). No authorization bypass was added.
- Exact imported Ctx/PrivateRoute/guard internals are outside this bounded review;
  deployed session validity and actual 401/403 cause remain unverified.
- Create requires ID `^[1-9][0-9]{0,39}$` and exact URL
  `https://www.facebook.com/groups/{external_group_id}/`; aliases are rejected.
- Alias rejection on POST does not explain failure of the independent GET.

## Confirmed UI issue and minimal change

- GET error mapping discarded ApiError.status and requestId, leaving a generic
  alert (403 used the full-page denied state). This is confirmed in source.
- Add only HTTP 400..599 and request ID matching `[A-Za-z0-9_-]{1,128}`.
- Never render error.message, code, details, body, headers or session material.
- Render loading, error and successful list states separately; empty requires
  successful settled data. Disable pagination while fetching or in error.
- Previous source already excluded empty on list.isError; simultaneous error /
  empty or a fake zero count is not established for this checkout/screenshot.
- No backend defect explaining the failed GET is confirmed; no speculative fix.

## Missing runtime evidence and validation

- Needed: failing GET's actual resolved URL/query, HTTP status (or transport /
  timeout outcome), safe request ID, and correlated redacted server exception.
- A successful response's structural Page shape is needed if decoding is suspect.
- No credentials, raw response body, schema dump or auth relaxation is needed.
- Tests authored for loading, 401/403/422/500, transport, safe diagnostics, zero
  success, exact query, duplicate submission and no automatic POST retries.
- Existing tests retain numeric canonical URL success, alias/no POST, 422 explicit
  correction and 409 reload using the current If-Match concurrency version.
- Tests/build/typecheck: NOT RUN, as required by the execution restriction.
