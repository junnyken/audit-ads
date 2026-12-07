# BM/VIA P1–P4 source integration review

Base: `7431f55`, dirty working tree; 2026-12-07. Source review only, not certification.
No test/build/application execution, network, DB, installation, commit or push performed.
Extension, Provisioner, worker, ip_shield, .vibe, obj and existing artifacts preserved.

## Confirmed integration fixes in this review
- `desktop/AdsOpsDesktop/Program.cs`: retry fixture now supplies page=1,
  page_size=200, total=0, total_pages=0; its old items-only payload failed P2 validation.
- `backend/app/services/references.py`: open SAVEPOINT before the translation try block;
  begin_nested autoflush failures now propagate without being mislabeled identity conflicts.
  Missing/empty diagnostic constraint names cannot match unnamed UniqueConstraints.
  Only an exact model UniqueConstraint name is translated; other IntegrityErrors propagate.
- `backend/app/api/v1/routers/meta_operations.py`: remove pre-discovery auto-unarchive
  of requested/default BM rows, which bypassed the new archived-BM guard.
  Keep requested_bm_ref because downstream response/matching code uses it.
- `backend/app/services/meta_discovery.py`: correct notification/references import order.
- Added `backend/tests/test_bm_via_identity_write_integration_standalone.py`:
  missing/foreign names, exact named mapping and pre-SAVEPOINT failure propagation.
  These tests are written, NOT run; mocks do not establish PostgreSQL transaction behavior.

## Verified by source inspection
- P1 helper accepts the API account/identity shapes; Accounts consumes all three tuple
  elements (title, rows, stable group key). BM/VIA identity uses IDs, not display labels;
  Client remains name-grouped. Grouping operates on the supplied page only.
- P2 DTOs inherit RegistryPage metadata; three API collection methods keep their public
  cancellation signatures and return DTO types. Backend page_response uses the same fields
  and zero total_pages for empty collections. Collector validates metadata/count/IDs/cap.
- Program and MainWindow cache callers use RegistrySnapshotScope; Load validates v2,
  backend/user/workspace and embedded identity. Save uses a temporary file then replacement.
- P3 helper types are extracted once; CloudFetchContracts and RegistryPaginationContracts
  link their respective source files into portable net8.0 projects. Desktop SDK default
  source inclusion covers both helpers. Bridge optionalSources matches DesktopUi types.
- ArchivedEntityError is a real ConflictError subclass: installed DomainError handler
  returns status 409 with code entity_archived. Quick-sync and sweep catch it before
  ConflictError; no synthetic API status was introduced to replace that mapping.
- Identity mutation SAVEPOINTs finish before audit.record; neither code commits the outer
  transaction. Sweep/quick-sync wrap individual imports, including their audit work.
- AST-only parsing/import-use scan found no unused import candidates in four P4 source
  files and the existing P4 standalone test. This is not a Ruff/typecheck/build result.

## Still requires CI and runtime evidence
- Run backend Ruff/full pytest, web lint/typecheck/tests/build, portable C# contracts,
  DesktopUi tests/typecheck/build and Windows desktop publish on the exact candidate.
- Real PostgreSQL named-constraint races, nested SAVEPOINT recovery, outer rollback of
  mutations AND audits remain unverified. SQLite/mocks cannot certify those properties.
- Windows DPAPI/replacement, cancellation/context changes during sync, offline hydration,
  optional-source failure UI and actual pagination under concurrent changes need runtime tests.
- P4 is NOT complete across quick-sync: other pre-existing restore/mapping paths remain,
  e.g. existing_a.archived_at=None, identity.archived_at=None and the later b_ref restore.
  Those paths were not broadened into this small integration fix; audit them before claiming
  whole-flow archive preservation. P1–P3 source presence also does not establish acceptance.

## Main-owned test-branch gate (proposal only; workflow not edited here)
In `.github/workflows/ci.yml`, replace ONLY the existing push branch list with:
`branches: [main, test/groups-registry-20261201, test/bm-via-stabilization-20261207]`
Desktop Windows workflow already has a path-filtered push trigger without a branch filter.
Main must include the new helpers/tests in the candidate and run/review CI for its exact SHA.
Passing CI permits further candidate evaluation; it does not close the runtime gate.
