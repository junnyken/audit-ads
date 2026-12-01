# Group migration test alignment — 2026-11-30

Corrected the five source-confirmed current-head downgrade assertion mismatches
identified in `docs/GROUPS_INTEGRATION_REVIEW.md`. Current head is
`0029_group_registry_rules`; downgrade toward `0027_p1_email_registry` reaches
0029 before 0028 and raises exactly:

`Group history is retained; use reviewed operational recovery.`

## Exact change scope

Only the current-head rejection assertion and its adjacent explanatory comment
changed in each of these existing files:

- `backend/tests/test_s1_spend_migration.py`
- `backend/tests/test_o4_migration.py`
- `backend/tests/test_o3_migration.py`
- `backend/tests/test_f1_facebook_identities.py`
- `backend/tests/test_f3_business_users.py`

The assertions now use an anchored regex for the full Group message with an
escaped final period. Downgrade targets, schema/table/column checks, version
checks and any count checks remain unchanged. The direct 0027 P1 and 0028
Reminder revision assertions in the spend test remain unchanged.

Added `backend/tests/test_groups_downgrade_contract_standalone.py`: three
parameterized cases import the actual 0027/0028/0029 migration modules, invoke
their downgrade functions, assert the exact revision-specific exception and
assert zero Alembic operation calls using a substituted mock. A fourth test
uses Alembic's script graph without an environment/connection to verify head
0029 and traversal `[0029, 0028]` toward 0027. No source-grep assertion is used.
This verifies rejection contracts and graph order, not a database rollback.

## Executed verification

From `backend`, using `/tmp/adsops-verify-20261128/bin/python`:

```bash
ENVIRONMENT=test \
DATABASE_URL=postgresql+psycopg://offline:offline@127.0.0.1:1/offline \
SECRET_KEY=offline-review-dummy-not-a-secret PYTHONPATH=. \
/tmp/adsops-verify-20261128/bin/python -m pytest --noconftest -o addopts= -q \
  tests/test_groups_downgrade_contract_standalone.py

/tmp/adsops-verify-20261128/bin/python -m ruff check \
  tests/test_s1_spend_migration.py tests/test_o4_migration.py \
  tests/test_o3_migration.py tests/test_f1_facebook_identities.py \
  tests/test_f3_business_users.py tests/test_groups_downgrade_contract_standalone.py
```

Final results: **4 passed in 0.56s**; targeted Ruff **all checks passed**.
Initial Ruff found import ordering in the new test; Ruff fixed only that file,
then both commands were rerun. The initial pytest run also passed all four tests.

## Limits

The five existing PostgreSQL test modules were **not run**: no authorized test
database connection is available for this task. No PostgreSQL/full-suite pass,
actual data preservation, schema/version retention on a database, deployed
backend behavior or Group concurrency guarantee is claimed. Their existing
retention checks are preserved for execution in the authorized database suite.

No application code, migration file, existing report, or pre-existing dirty
Group/Fanpage work was edited. No database, network, production, service/stack,
commit, push or nested worker action was performed.
