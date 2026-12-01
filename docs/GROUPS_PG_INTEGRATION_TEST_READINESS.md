# Groups PostgreSQL integration test readiness

Baseline: `ebd2e20`. Scope: tests and this report only. Existing dirty Group/Fanpage work was preserved; no application, migration, workflow or existing documentation was edited.

## Written coverage (not PostgreSQL execution evidence)

`backend/tests/test_groups_postgres_integration.py` adds six comprehensive tests:

1. Existing `migrated_database` upgrades the dedicated PostgreSQL database; assert exact Alembic head `0029_group_registry_rules`, both tables, and actual PostgreSQL SQLSTATE `23503` for a foreign-group active revision UPDATE and cross-workspace revision INSERT. Failed statements use SAVEPOINT rollback.
2. Owner login → create → rules draft → approve → local draft precheck → archive. Assert persisted active revision, approval actor, archive state, version changes and exactly the four expected mutation audit actions.
3. A password-hashed fixture account with a real buyer membership in the owner's workspace logs in through the actual login endpoint and receives 403. A separately authenticated foreign owner receives 404 for detail, rules, archive and precheck, without mutation audit.
4. A successful update advances the version; stale quoted If-Match receives 409, leaves the winner intact and adds no audit.
5. Narrow failure injection in `AuditLogService.record` for `groups.updated` only: real authenticated update flushes, audit fails, response is 503, independent subsequent request sees original version/name and no update audit.
6. Two independent PostgreSQL connections with explicit transactions contend for the same row using FOR UPDATE. The contender must time out with SQLSTATE `57014`; after holder commit, it must acquire that row. SET LOCAL statement timeouts are 1500/750 ms. This verifies PostgreSQL row locking, **not** a simultaneous pair of full authenticated service mutations or authorization-revocation race.

Uses package-qualified `tests.conftest` and `tests.schema_reset_guard` imports and existing `migrated_database`, `db_session`, `client`, owner and login patterns. No minted tokens, dependency overrides, fake contexts or relaxed authorization. Synthetic accounts use the existing password-hashing account helper and current team-test email pattern; no registration, invitation email, external Meta request or notification send is requested by these tests.

## Execution gate

Outside exact `CI=true`, a module skip marker prevents test setup (including session autouse schema reset). Offline collection imports definitions but does not execute fixtures.

Inside CI there is no blanket skip: existing reset guard must accept `ENVIRONMENT=test`, `ADSOPS_ALLOW_TEST_SCHEMA_RESET=1` and PostgreSQL `*_test`; additionally this module requires the existing workflow target tuple `(localhost, 5434, adsops_test, adsops)`. Misconfiguration raises before fixture reset. No new service, container, workflow or database is introduced.

Existing CI is responsible for its dedicated PostgreSQL service and reset authorization. In that existing job, the focused command is:

```sh
cd backend
python -m pytest tests/test_groups_postgres_integration.py -q
```

Do not copy reset flags onto an unverified database. The module delegates migration/reset/truncate to existing guarded fixtures; it does not run migrations itself or create metadata tables.

## Actual offline verification

Used the already available `/tmp/adsops-verify-20261128/bin/python`; installed nothing.

```sh
/tmp/adsops-verify-20261128/bin/python -m py_compile backend/tests/test_groups_postgres_integration.py
ruff check backend/tests/test_groups_postgres_integration.py
cd backend && /tmp/adsops-verify-20261128/bin/python -m pytest tests/test_groups_postgres_integration.py --collect-only --noconftest -q
```

Results: compile exit 0; Ruff exit 0 (`All checks passed!`); collect-only exit 0, six test definitions collected. Initial Ruff found three nested-context style violations; these were corrected before the final checks. Collection does not resolve/run fixtures or prove PostgreSQL behavior.

**PostgreSQL execution: not run, not passed.** This environment has no authorized PostgreSQL service/test DB. No test was executed against a dummy URL, live database or provider. The existing CI must still run the file to establish migration, real authentication/authorization, transaction and locking results. No confirmed application defect was established offline and no speculative application/schema fix was made.

No stack/service, network operation, install, commit, push, deploy or migration was performed.

Read-scope deviation: the requested ten-repository-file cap was exceeded by bounded follow-up searches of the existing CI workflow, auth dependency, authorization lock service, role enum and matcher. Those searches were read-only and were used to avoid guessing the CI target, context chain, buyer role or response shape.
