# Spend reader scope fix

## Scope and audit

Baseline: `f60a1ab`. The authorized change is limited to
`resolve_spend_connection`, standalone regression tests, and this document.
Existing dirty Fanpage files and project documentation are preserved.

The resolver first looked up the account's Business Manager (BM), but in
production/prod/staging it then chose an arbitrary other BM's reader, preferring
a vault reader. This could also bypass a target BM's reconnect gap. This is a
local resolver defect; no upstream/provider cause is asserted or verified.

## Contract and design

An account resolves only when it is unarchived, has a usable canonical external
account ID, has an unarchived BM with a nonblank external ID, and that exact BM
ID has an entry in the existing reader map. Missing links return `None`
(`not_observable`). The result is identical across deployment environments.

`reader_map` and credential resolution are unchanged: per-BM server credential
fallback remains deliberate; vault reconnect requirements never permit switching
to a different identity. No provider calls, warmup, new endpoint, schema, state,
UI, or credential behavior were added.

Targeted searches across `backend/tests` for `resolve_spend_connection`,
`_connections_by_business`, `reader_reconnect_required`, cross-business and
fallback references found no existing assertion requiring the removed
cross-BM resolver fallback. Existing
`test_multi_reader_credentials.py::test_a_business_without_one_falls_back_to_the_server_token`
asserts the distinct, preserved per-BM credential contract.
`test_o4_credential_check.py` already expects reconnect-required accounts to be
not observable and refresh to return 409. Existing tests were not weakened or
edited.

## Verification

The new tests mock `reader_map` and the session; session execution is asserted
absent. They cover production, prod, staging and test environments: empty map,
other-BM readers of every source, reconnect gap with another vault reader,
exact success among multiple maps for every source, archived account/BM,
missing/invalid external account IDs, missing/blank BM IDs, and trimmed exact BM
matching.

Run from `backend`:

```bash
ENVIRONMENT=test \
DATABASE_URL=postgresql+psycopg://dummy:dummy@127.0.0.1:1/dummy \
JWT_SECRET=standalone-dummy-not-for-live PYTHONPATH=. \
/tmp/adsops-verify-20261128/bin/python -m pytest --noconftest \
  tests/test_spend_reader_scope_standalone.py -q
/tmp/adsops-verify-20261128/bin/ruff check \
  app/services/spend_service.py tests/test_spend_reader_scope_standalone.py
```

Results: 68 tests passed; targeted Ruff passed. The initial edit command used an
unavailable `python` executable and did not apply; tests against the unchanged
resolver failed. The patch was then applied with the specified interpreter and
the tests rerun successfully. No network/provider/live database, stack, commit,
push, or deployment was used. Full DB-backed integration tests were not run;
this verification proves resolver selection with a mocked map, not live access.
