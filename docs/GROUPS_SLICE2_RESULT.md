# Groups slice 2 — local backend result

Implemented registry, rule revisions and deterministic draft checks locally. No runtime/deployment claim.

## Scope and files

7 new files:
- `backend/app/models/group_registry.py`
- `backend/app/schemas/group_registry.py`
- `backend/app/services/group_registry.py`
- `backend/app/api/v1/routers/groups.py`
- `backend/tests/test_groups_registry_standalone.py`
- `backend/alembic/versions/0029_group_registry_rules.py`
- `docs/GROUPS_SLICE2_RESULT.md`

2 existing files changed only for integration: `backend/app/models/__init__.py` (model exports/registration) and `backend/app/api/v1/__init__.py` (router import/include). Importing the existing Alembic env's `app.models.entities` initializes this package and registers both new models.

Existing Fanpage/i18n/security/docs edits and slice 1 files were retained. No edits to API/ARCH/FEATURES/TEST_LOG. Audit read 16 existing repository files, exceeding the requested target of <=12; no repository-wide content scan or root test suite was run.

## Behavior and contract

- 10 dashboard endpoints under `/api/v1/groups`: POST/GET collection; GET/PATCH detail; POST archive; GET/POST rules; PATCH revision; POST revision approval; POST draft-check.
- OWNER and ADMIN only, using actual existing role enums. BUYER/VIEWER/AUDITOR are explicitly denied rather than granted unscoped access. No new role or two-person approval requirement; the sole owner can approve their own draft.
- Reuses email registry's ordered workspace/user/member/device locks, active-seat/session revalidation, writable-license gate, private route error sanitization/no-store, ETag parsing and audit service. No email encryption or email lookup is called.
- Exact positive numeric ID as a string (up to 40 digits), exact `https://www.facebook.com/groups/<id>/` only. No aliases, canonicalization fetch, query, fragment, credentials, alternate host, port or encoded path. Display name <=160 characters. Ownership classification is metadata independent of declared Facebook role; it grants no authorization. Declaration source/time can remain unknown. Optional responsible member must be active/eligible in this workspace.
- PATCH changes only supplied metadata fields and validates the merged record. Archive preserves the row. IDs/canonical identity cannot be edited. Duplicate IDs remain reserved after archive.
- **Every existing-resource mutation, including revision creation/edit/approval, uses quoted If-Match of the GROUP version.** Every such operation advances the group version. This is one shared concurrency token for the whole aggregate, including all revisions, rather than independent tokens that can diverge. Missing=428, malformed=422, stale/archived/immutable/duplicate=409. GET/create/PATCH/archive return group ETag; revision operations return `group_version` and revision metadata.
- Revision sequence/version, SHA-256 content hash, explicit draft-to-approved action, approval actor/time and group active pointer. Approved revisions cannot be edited or approved again; create a new draft. New drafts leave the old approved revision active until explicitly approved. Revision lookup validates workspace AND group; composite FKs bind revisions and active pointers to the same workspace/group.
- Rules use slice 1's actual `Rule` schema: rule_id, severity block/warn, terms, mode whole_word/substring, sentence-local exceptions. <=100 rules, <=20 combined terms/exceptions per rule, <=120 characters per term, <=64 KiB serialized request. Manual rule provenance with optional exact same numeric Group URL; URL is a supplied reference, never fetched or presented as verification. Credential-like rule/name values and sensitive/extra payload fields are refused.
- Draft <=20,000 characters. Calls the existing pure `check_draft` engine without changing it. Only the current approved revision is used; missing approval or archived group returns `not_checked`. Outputs bounded rule IDs/severity/counts, matcher version, group/revision versions and hash; never snippets or submitted draft. Check is read-only with no check audit, draft persistence or logging. No rule evaluation claims Facebook acceptance or validates membership.
- Every mutation adds an audit row with entity ID, group version and optional revision ID in the same transaction. No names, URLs, rules or draft text in audit metadata. Both synchronous audit failure and actual audit INSERT failure roll back domain changes.

## Verification

All commands below ran from `backend` using the existing interpreter, without installation/network/live DB:

```sh
/tmp/adsops-verify-20261128/bin/python -m alembic heads
# Before: 0028_email_registry_reminders (head)
# After: 0029_group_registry_rules (head), down_revision 0028_email_registry_reminders

/tmp/adsops-verify-20261128/bin/python -m pytest --noconftest tests/test_groups_registry_standalone.py tests/test_group_content_rules_standalone.py -o addopts='' -q
# 49 passed: 26 registry/API/migration cases and 23 existing slice 1 cases.

/tmp/adsops-verify-20261128/bin/python -m ruff check app/models/group_registry.py app/schemas/group_registry.py app/services/group_registry.py app/api/v1/routers/groups.py tests/test_groups_registry_standalone.py alembic/versions/0029_group_registry_rules.py app/models/__init__.py app/api/v1/__init__.py
# All checks passed.
```

Isolated SQLite StaticPool API fixture creates relevant tables only, enables foreign keys, overrides dashboard context, rolls back requests and disposes its engine. Migration test invokes only 0029's upgrade through Alembic Operations in another private in-memory SQLite database with prerequisite tables. It checks single head, parent revision, column/type/nullability, unique/check constraints and active-pointer FK. This is not a full historical migration-chain upgrade.

Coverage includes both ownership types/unknown, partial edits, archive, role denial, foreign member/group/revision denial, stale/missing versions, invalid URLs/IDs/payloads, rule limits, explicit approval, immutable approved revisions, current revision selection, warnings/violations/exceptions, missing approval, draft response/database/audit non-persistence, composite active-pointer rejection, and audit rollback. Router integration import was checked locally: 10 Group routes registered; no lifespan/server started.

## Limits / needs_main_action

- SQLite does not establish PostgreSQL row-lock/deadlock behavior or validate the PostgreSQL-specific ALTER FK branch. No PostgreSQL/staging/runtime checks were performed.
- Responsible-member workspace validation is enforced by the locked existing membership service; existing workspace_members schema is not altered to add a composite FK. Registry/revision association and active pointer have composite database FKs.
- No BUYER assigned scope, viewer access, UI integration, dedicated attestation/history endpoint, pagination of revision history, rule context fields beyond slice 1, or provider verification in this slice. Rules/history GET returns local revisions. These are intentional bounded API limits, not implemented capabilities.
- No network/provider/browser, install, new stack, live database, commit, push or deployment.
- `needs_main_action`: before any real migration/deploy, confirm target and schema head, obtain backup/restore evidence, review migration SQL and PostgreSQL FK/locking behavior, then apply/redeploy/read back under separate operational scope. Application rollback should retain additive tables and history; downgrade deliberately refuses destructive removal. No operational action was taken here.
