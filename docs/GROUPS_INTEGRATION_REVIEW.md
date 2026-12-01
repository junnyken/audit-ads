# Group integration review — 2026-11-30

Verdict: **local checks PASS; PostgreSQL execution and deployed backend gates UNRESOLVED; full-CI regression identified.** No migration, commit, push, deploy, provider request, new service or stack was performed. Existing Group/Fanpage work was preserved. Only this report and `backend/tests/test_groups_pg_contract_standalone.py` were added; no application code was changed.

## Confirmed finding

**P2 — existing downgrade tests expect the previous head's exception.** At head `0029_group_registry_rules`, downgrading to `0027_p1_email_registry` first invokes 0029's downgrade, which raises `Group history is retained; use reviewed operational recovery.` (`backend/alembic/versions/0029_group_registry_rules.py:81–82`). These tests still require `Reminder schema is retained`:

- `backend/tests/test_s1_spend_migration.py:61–65`
- `backend/tests/test_o4_migration.py:69–73`
- `backend/tests/test_o3_migration.py:57–61`
- `backend/tests/test_f1_facebook_identities.py:87–91`
- `backend/tests/test_f3_business_users.py:63–67`

Scenario: the normal migration fixture upgrades an isolated PostgreSQL database to current head, then these tests request downgrade. Alembic stops at 0029, so their regex assertions fail even though history is correctly retained. This is a source-confirmed assertion mismatch, **not an observed PostgreSQL/full-suite failure in this session**. Update those specific assertions in a separately authorized change while preserving the schema/version retention checks. Do not replace every occurrence of 0028: the predecessor assertion and direct 0028 downgrade tests remain valid.

## Migration evidence — offline PostgreSQL, not execution

The new regression file calls the actual 0029 `upgrade()` inside `Operations.context(MigrationContext.configure(dialect_name="postgresql", opts={"as_sql": True, ...}))`. It creates no engine or connection. Captured table definitions are compared with both ORM tables for PostgreSQL column types, nullability, primary keys, unique constraints, checks, and FK source/target columns and update/delete actions.

Three new checks pass. Actual generated SQL has this order:

```sql
CREATE TABLE group_registry_entries (...);
CREATE TABLE group_rule_revisions (...);
ALTER TABLE group_registry_entries ADD CONSTRAINT fk_group_active_rules
  FOREIGN KEY(workspace_id, id, active_rules_id)
  REFERENCES group_rule_revisions (workspace_id, group_id, id);
```

The active-rules constraint occurs **once**, after both tables; it is absent from the first CREATE TABLE. Thus `use_alter=True` at migration lines 38–43 plus the explicit operation at 71–78 does not emit a duplicate FK in this path. Revision CREATE includes the reverse composite FK; both referenced composite tuples have corresponding UNIQUE constraints. UUID, timezone-aware timestamps and JSON compile to PostgreSQL types. This establishes emitted DDL order/parity, not server acceptance, migration atomicity, catalog state, concurrent behavior or actual constraint enforcement on PostgreSQL.

The existing SQLite migration test also verifies the head is 0029 and predecessor is 0028. PostgreSQL lock behavior (`FOR UPDATE`), concurrent version checks and cyclic-FK flush behavior remain real-database gates.

## API / transaction / privacy review

- API wiring: `backend/app/api/v1/__init__.py:16,61` imports/includes Groups. Router uses the production `Ctx`, `PrivateRoute`, and version parser (`backend/app/api/v1/routers/groups.py:8–14`). Top-level application startup/middleware was not exercised.
- Real `ApiContext`, `AuditLogService` and the actual Group service/Email Registry authorization guard are used by the existing in-process tests. The fixture **overrides `get_email_registry_context`** and mounts only the Group router on a small FastAPI app (`backend/tests/test_groups_registry_standalone.py:48–61`). This is in-process ASGI integration, not a deployed/running backend, and does not verify login/token resolution, API-key exclusion, production dependency cleanup or app lifespan. No fake permission guard is used.
- Guard re-reads and locks workspace, users and memberships, validates active seats/device sessions, applies OWNER/ADMIN restriction, and write availability (`backend/app/services/email_registry.py:120–203`; Group service 25–28). Group/revision reads filter workspace IDs; writes check group version under row lock (Group service 30–50, 162–175). PostgreSQL serialization is not proved by SQLite.
- Group mutations flush, audit and commit through context; integrity/audit failures rollback (`backend/app/services/group_registry.py:89–104`). Existing tests cover failed audit calls and failed audit inserts during approval, preserving draft state, active pointer and group version.
- Missing If-Match returns 428; stale group version returns 409; parser requires a quoted positive integer (`backend/app/api/v1/routers/email_registry.py:66–71`). Rules writes also consume the **group** version; approved revisions reject mutation (Group service 178–179).
- `PrivateRoute` applies `Cache-Control: no-store` on success and handled validation/domain/unexpected errors and sanitizes unexpected failures (`backend/app/api/v1/routers/email_registry.py:25–54`). Draft checks return rule IDs/counts and evidence, not submitted text; the existing test checks a draft marker is absent from response and Group/revision/audit tables. This does not establish behavior of global middleware/logging or infrastructure caches.
- No further confirmed application defect was found within the bounded review. This is not an all-stable/security certification.

Ten primary source/test files were inspected: migration, Group model/service/matcher/schema/router, API router wiring, shared Email router/service, and Group standalone tests. Additional narrowly targeted searches located CI configuration and the stale migration assertions; no wholesale environment/configuration read was performed.

## Executed checks

From repository root:

```bash
cd backend
ENVIRONMENT=test \
DATABASE_URL=postgresql+psycopg://offline:offline@127.0.0.1:1/offline \
SECRET_KEY=offline-review-dummy-not-a-secret PYTHONPATH=. \
/tmp/adsops-verify-20261128/bin/python -m pytest --noconftest -o addopts= -q \
  tests/test_groups_pg_contract_standalone.py \
  tests/test_groups_registry_standalone.py \
  tests/test_group_content_rules_standalone.py
```

Result: **52 passed in 7.81s** (49 existing, 3 new). No root conftest was loaded. SQLite databases were private/in-memory fixture databases; the PostgreSQL URL above is an inert dummy for import-time engine configuration. No app lifespan or real PostgreSQL query ran. Initial attempt with `DATABASE_URL=sqlite://` failed collection because application engine pool options reject SQLite SingletonThreadPool; rerun with the dummy PostgreSQL URL passed. Generated SQL was separately printed from the same offline fixture to verify the evidence above.

## Remaining gates and existing CI recommendation

Inventory supplied for this task: no psql/postgres binary, no existing Docker containers, and no configured staging/test database URL or live API/login variables. No existing accessible isolated PostgreSQL runtime was identified. No new runtime was created. Actual PostgreSQL execution cannot be claimed.

The repository's existing `.github/workflows/ci.yml:24–39,62–69` declares a dedicated PostgreSQL 16 test service and runs the full backend suite with explicit test-schema-reset authorization. That describes CI configuration, not an accessible running database here. **No CI was triggered** (that would create a runtime and is outside this authorization).

When that existing isolated CI environment is already running and authorized, its configured test environment can run these existing checks without inventing a staging endpoint:

```bash
cd backend
python -m pytest -q tests/test_s1_spend_migration.py \
  tests/test_o3_migration.py tests/test_o4_migration.py \
  tests/test_f1_facebook_identities.py tests/test_f3_business_users.py
# Then the existing CI full-suite command:
python -m pytest -q
```

These commands deliberately load the normal migration fixture and may reset its database: run **only** against the CI job's dedicated test database under its existing reset authorization, never against an arbitrary URL. The five assertion mismatches above must be resolved for a green full suite. Existing Group standalone tests still use SQLite even in CI; their success there would not establish PostgreSQL Group API/concurrency coverage. A PostgreSQL-backed lifecycle test with real authentication/context, cross-workspace rejection, stale-version concurrency, audit rollback, and cross-group active-rules FK rejection is still needed before closing those gates.

Precise missing access for actual execution: an **existing, explicitly identified isolated PostgreSQL test runtime/database**, its authorized test connection supplied securely, and confirmation that normal migration-fixture reset is allowed there; alternatively access to results from an already authorized existing CI run containing this work. For deployed backend checks: an existing authorized test API endpoint and test identity/access mechanism. Do not expose credentials in the report, create a second beta, bypass reset guards, or apply 0029 to production to obtain evidence.
