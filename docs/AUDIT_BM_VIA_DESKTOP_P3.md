# BM/VIA desktop P3 — partial implementation, not release verification

Base: HEAD `7431f55`, with the existing dirty P1/P2 work retained.
Scope: six optional observations only: health summary/rows, readiness summary/board,
alerts summary/list. No health or readiness domain rule changed.

## Implemented

- `ModelsAndConfig.cs`: small typed `CloudFetchResult<T>` / `CloudFetchContracts`
  helper and transport-only metadata. Success includes real zero/empty responses.
  Failed first load has no value/last-success. Same verified scope can retain a
  prior successful value; failure does not advance its last-success timestamp.
  Scope mismatch rejects old values. Metadata contains no JWT or response body.
  Existing client API 401 prefix maps to expired, 403 to forbidden; only fixed
  safe text crosses the bridge. Caller cancellation propagates; timeout becomes
  an optional error. Existing API session observer continues to handle expiry.
- `MainWindow.cs`: six independent staged results, then publication behind P2's
  final context/cancellation checks. Identity/context clearing also clears source
  metadata. Core can publish with explicit partial status; optional failure is
  not reported as a complete Cloud sync. Other optional catches also mark the
  cycle partial, but retain their existing fallback semantics (deferred).
- `MainWindow.WebShell.cs`, `DesktopWebUiBridge.cs`, UI types: metadata bridge;
  health total no longer inferred from the capped health list. Legacy numeric
  DTO defaults require checking source metadata to establish whether known.
- `HealthTokensTab.tsx`: existing surface above tabs/WorkInbox shows each source's
  error, retained-data status, attempt and last successful fetch with accessible
  alert/status roles. Unknown health summary metrics display “Chưa có dữ liệu”,
  with muted indicators. Successful zero remains numeric zero. Summary and list
  remain separate; list limits 100/200/25 are explicit, not aggregate totals.
- Cache: P2 scope binding/atomic write unchanged. Health summary is excluded
  from new snapshots and ignored on hydration of old snapshots, whose health
  metadata cannot establish freshness. Optional observations remain memory-only.

## Validation and remaining work

**PARTIAL. Tests/build NOT RUN.** No compliant OS sandbox was supplied and the
request prohibits execution. No install, network/provider/DB calls, deployment,
commit, push, artifact generation or nested worker. Static source review only;
`git -c core.whitespace=cr-at-eol diff --check` passes (existing CRLF source).

Seven-file ceiling used by six implementation files plus this audit. To honor
that ceiling, **portable CloudFetchContracts test project, focused fake-state UI
 tests and the new Windows CI contract step have NOT been authored**. Existing
RegistryPaginationContracts workflow invocation is untouched. Required follow-up:

1. Isolate/link the pure helper into portable contracts and cover success-zero,
   first failure, same-scope retained data, scope mismatch, 401/403, cancellation,
   timeout and last-success remaining unchanged. Do not invoke live APIs.
2. Fake-state UI tests: unknown vs successful zero; source-specific partial,
   forbidden/expired, retained as-of timestamp, no bridge/provider calls.
3. Add only the new CloudFetchContracts invocation to Windows CI, preserving
   RegistryPaginationContracts. Run under the main agent's compliant CI sandbox.
4. WorkInbox's own row-count/empty wording is unchanged; the parent banner gives
   source availability, and displayed row counts are observations, not totals.
   Direct WorkInbox rendering outside HealthTokens does not yet expose metadata.

Other optional APIs (tokens, drafts, cron, spend, etc.) are explicitly deferred.
No change to ExtensionProvisioner, backend/extension, P1 web or shared central docs.
This patch must not be described as P3 complete or runtime verified.
