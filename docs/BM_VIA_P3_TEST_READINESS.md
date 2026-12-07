# BM/VIA P3 — tests authored, execution pending

Status: **NOT RUN / NOT PASSED. P3 is not complete or CI-verified.**
This follow-up implements the missing tests and CI wiring identified in
`AUDIT_BM_VIA_DESKTOP_P3.md`; it does not supersede that audit's runtime caveats.
No compliant OS sandbox was supplied. The requested source-only restriction
prohibits running target tests/builds here. Main coordinates source review and
execution separately.

## Changes

- `desktop/AdsOpsDesktop/CloudFetchResult.cs`: move the existing
  `CloudSourceState`, `CloudFetchResult<T>` and `CloudFetchContracts` declarations
  out of `ModelsAndConfig.cs` unchanged, with their required framework imports.
  The declarations are removed from the old file, avoiding duplicate classes.
  This is the minimal portability change: the contract executable links the
  actual production helper without the Windows/DPAPI/model dependency graph.
  No fetch behavior, public/internal names or classification rules were changed.
- `desktop/tests/CloudFetchContracts/CloudFetchContracts.csproj` and `Program.cs`:
  package-free `net8.0` console assertions, nonzero exit on any case failure.
  Fake delegates only; no WPF, provider requests or external test packages.
- `desktop/DesktopUi/src/test/desktop.cloudFetch.test.tsx`: render the real
  `HealthTokensTab` and its children with `PREVIEW_FALLBACK_STATE`. No target or
  child component mocks. Fake WebView host and fetch spy check zero outbound
  calls after cleanup for every case, including rerenders and local navigation.
- `.github/workflows/desktop-windows.yml`: add CloudFetchContracts invocation
  and explicit exit-code guard to the existing portable contract step. Preserve
  the existing RegistryPaginationContracts invocation and all other steps.
  Existing UI tests/typecheck steps are responsible for the new UI test file.

## Authored cases — all awaiting execution

| Surface | Assertions | Result |
| --- | --- | --- |
| C# known zero/empty | Summary total zero and empty array remain successful known values; successful timestamps parse | NOT RUN |
| C# first failure | Null value, no data, no last-success; fixed safe error and attempt timestamp | NOT RUN |
| C# same verified scope | Same last-good object survives repeated generic failure, timeout and uncancelled task cancellation; exact last-success unchanged; prior metadata unchanged | NOT RUN |
| C# scope mismatch | Prior successful data is rejected, last-success cleared, prior scope metadata unmodified | NOT RUN |
| C# incomplete prior state | Missing metadata, false HasData or missing old value cannot establish retained data | NOT RUN |
| C# 401/403 | Both HttpRequestException status codes and legacy API prefixes map expired/forbidden; first-load unknown vs same-scope retained data; fixed safe messages | NOT RUN |
| C# caller cancellation | Cancelled caller token plus cancellation exception propagates the original exception; prior metadata unchanged | NOT RUN |
| C# timeout/input error | TimeoutException and TaskCanceledException without caller cancellation become optional errors; async and synchronous ArgumentException plus null response yield unknown data; raw-body sentinel absent from serialized metadata | NOT RUN |
| UI missing/unknown/failed summary | Zero-valued DTO defaults render unknown metrics and total, six source alerts, no invented last-success | NOT RUN |
| UI successful zero | Numeric zero and total zero display; all six independent source statuses and timestamps; explicit list limits 100/200/25 | NOT RUN |
| UI partial availability | Successful summary remains known while health rows are forbidden, readiness summary expired and alerts list unavailable; three statuses and three alerts, correct source-specific messages | NOT RUN |
| UI retained summary | Retained nonzero metrics/aggregate total, visible stale-data warning and exact last-good timestamp across failed rerenders; attempt timestamp advances independently | NOT RUN |
| UI outbound behavior | No WebView postMessage or fetch calls from any case, including local health-tab selection | NOT RUN |

The C# console groups related assertions into six named cases. The UI file
defines six cases after the three-way unknown-state parameterization. These
are authored coverage statements, not observed passing results.

## Static checks and execution handoff

- `git -c core.whitespace=cr-at-eol diff --check`: passed for tracked changes
  in the dirty worktree. New source files also receive static whitespace and
  project-link checks; these checks do not establish C# or TypeScript compilation.
- Targeted source review: helper declarations were extracted without a semantic
  fix. No additional source defect is asserted resolved by this test patch.
- Pending on main's compliant CI runner:
  `dotnet run --project desktop/tests/CloudFetchContracts/CloudFetchContracts.csproj --configuration Release`.
- Pending in `desktop/DesktopUi`: `npm test -- src/test/desktop.cloudFetch.test.tsx`
  and `npm run typecheck`, followed by the existing complete Windows workflow.
  No local target execution, build, dependency install or artifact generation
  was performed. No CI run was triggered by this work.

Existing dirty P1/P2/P3 work and active P4 backend files are preserved. No
backend/extension edits, live API/DB/provider calls, deployment, new stack,
commit, push or nested worker. Other optional sources beyond the six named
health/readiness/alerts observations remain deferred. These isolated tests do
not verify MainWindow publication/cancellation races, session expiry handling,
cache hydration, live providers or Windows GUI behavior; main's separate source
review and execution must assess those limits before declaring P3 complete.
