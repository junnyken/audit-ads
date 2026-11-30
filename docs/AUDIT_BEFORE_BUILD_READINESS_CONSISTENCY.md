# R1 — Current read-only readiness consistency

Author: authorized implementation agent; Date: 2026-11-30; Parent: A1.

Context / Audit Before Build: summary counted persisted status; board filtered that
status before recomputing and limiting. Detail persist=False also recomputed evidence
by mutating checklist rows. These are API/state-machine/testing gaps.

Goal: summary, board and status filter describe current recorded evidence.
Constraints: reuse existing rules; unknown stays unknown; workspace and visibility
scope retained; archived accounts counted separately; GET never writes; no new schema,
provider calls, mass completion, deploy or migrations. User explicitly authorized repair.

Scope: domain unchanged; services share bounded keyset batches and current evidence
projection; API shapes unchanged, invalid board status yields 422; UI unchanged.
Design Choice: evaluate existing engine read-only at one request timestamp; aggregate
all batches for summary and filter before board page limit, UUID ascending order.
Evidence projection uses the existing precedence without changing stored items.

Test Plan: isolated SQLite service/router regression and pure engine tests; lint and
local frontend build; PostgreSQL/real authentication/runtime validation left to main.
Success: stale stored status cannot change counts/filter membership; no writes/audits;
query count grows by batches rather than accounts; full summary universe traversed.
Remaining limits: exact summary/filter require scanning visible accounts; separate HTTP
requests can differ when data or time changes. No live verification authorized.
