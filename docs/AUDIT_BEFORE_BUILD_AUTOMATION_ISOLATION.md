# AUTO-ISOLATION — Bounded automation failure isolation

- Parent phase: A4 / S1 / O3 / O4 hardening
- Author: Nguyễn Thiên Triều <trieunt@matbao.com> (environment/git)
- Date: 2026-11-30

## Context
Read CLAUDE.md, MINI_SPEC_PLAYBOOK.md and relevant FEATURES/ARCH/API/TEST_LOG
sections. Dispatch currently shares one transaction across workspaces and the loop
shares one try across six jobs. Row claims use FOR UPDATE SKIP LOCKED; leases and
attempts are flushed but not committed before transport send.

## Goal
Keep unrelated job/workspace failures from suppressing later work or rolling back
previously committed workspace delivery evidence.

## Constraints
1. No schema, enum, endpoint or UI change.
2. Keep zero/off defaults and cadence, batch bounds and shutdown behavior.
3. Keep row locks until the workspace outcome commits; no early claim commit.
4. Delivery changes, attempts and permanent audit remain in one transaction.
5. No exactly-once claim or invented SENT evidence.
6. No live send, provider/DB access, deployment, stack or migration.
7. Preserve unrelated .vibe dirt; no commit/push.

## Scope
A. Domain model: unchanged.
B. Service: independent job exception handling and workspace transactions.
C. API: unchanged; owner request dispatch retains request transaction ownership.
D. UI: unchanged.
E. Tests: offline fake transport/session contracts; no root PostgreSQL fixtures.

## Audit Before Build
- architecture/state_machine: shared loop exception skips later due jobs.
- data_model: later workspace rollback can erase earlier delivery/attempt/audit evidence.
- observability: totals must count committed outcomes only and record workspace failures.
- deployment: dispatcher omits existing sweep cadences/batches and reader settings.
- testing: root conftest drops public schema and truncates tables; exclude it.
- User decision: implement the three confirmed gaps under the explicit scope in
  this task; no release actions or protocol/schema expansion.

## Design Choice
Reuse the existing session and service: commit each workspace before accumulating
its totals; rollback only the failed workspace and continue, recording partial/failed
operational evidence. Keep locks throughout each workspace batch. Independently
catch each scheduled job; existing pass functions retain their operational recording.
Wire existing settings only. Per-delivery commits would change batch lock ownership;
a durable send protocol would need broader design, so neither is introduced here.

## Test Plan
Unit/regression: each earlier job failure with later due jobs, cadence/off/shutdown;
fake transport plus real delivery transition code, session commit/rollback and
operational outcomes, commit failure after send. Configuration source contracts.
PostgreSQL integration/migrations and live verification deliberately unrun.

## Success Criteria and Limits
Later due jobs still execute after failure; committed workspace evidence survives
later workspace failure; failed workspace results never count as committed sends.
Provider acceptance followed by process/flush/commit failure remains ambiguous and
may be retried, including within a workspace batch or owner HTTP dispatch request.
No exactly-once guarantee. PostgreSQL locking remains to verify in isolated CI.
