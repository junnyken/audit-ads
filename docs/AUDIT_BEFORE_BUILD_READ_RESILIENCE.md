# READ_RESILIENCE — stored-read performance resilience

- Parent: AdsOps stored readers; date: 2026-11-30; author: delegated implementation agent.
- Context: CLAUDE, MINI_SPEC_PLAYBOOK, FEATURES, ARCH, API and TEST_LOG; user authorizes source-only fixes and offline checks, no release/live access.
- Goal: bound stalled browser reads and avoid transferring historical observations to early-risk Python code.
- Constraints: preserve workspace/account/status/archive filters and observed_at DESC/id DESC ties; no migration, provider call, live DB, deployment, new wording/layout or mutation retry.
- Scope A/domain: unchanged. B/service: SQL row_number per account. C/API: unchanged server contract, GET client default deadline 30s including body; explicit timeout overrides. D/UI: Overview and shared spend summary consumers pass cancellation. E/tests: offline request lifecycle and PostgreSQL SQL/session contracts.
- Audit: frontend_UX/API gap: controller existed only with options; body race already supported and reused. Architecture gap: early-risk materialized all successful history. Correct filters and ordering retained.
- Design choice: conservative 30s client read deadline (above reported 15.5s readiness sample, not a service SLA); use existing DOMException error path. SQL window selects ranked ids then ORM rows; no arbitrary history cap.
- Test plan/success: stalled headers/body reject, cancellation and cleanup work, writes retain behavior, independent reads succeed; PostgreSQL compiled statement filters before ranking and returns rank=1, with deterministic ties. No SQLite or shared DB claims.
- Live verification: prohibited by assignment. Reported frontend TLS timeout and variable backend readiness remain unresolved; these source fixes do not establish root cause or fix TLS.
- Remaining limits: no PostgreSQL execution/EXPLAIN or production performance measurement; release belongs to main.

## Implementation report

Summary: implemented the two audited gaps, preserving write behavior and observation selection.
Changed files (12): frontend/src/lib/api.ts; frontend/src/pages/Overview.tsx; frontend/src/components/SpendSummaryCard.tsx; frontend/src/components/PlatformStatusSummaryCard.tsx; backend/app/services/early_risk_detector.py; frontend/src/test/api-read-resilience.test.ts; backend/tests/offline/test_early_risk_latest_contract.py; this audit/report; FEATURES.md; ARCH.md; API.md; TEST_LOG.md.
New API/DB/state: none; no migration.
Tests: 8 frontend tests and 2 offline SQL/session contracts passed; targeted Ruff/ESLint and frontend typecheck passed. See TEST_LOG for exact commands, setup failure and practical limits. No database integration or live tests run.
Success criteria: offline tests confirm bounded full-operation reads, cancellation/cleanup and independent query functionality; PostgreSQL compilation confirms deterministic latest-per-account selection before ORM materialization. Real DB performance remains unverified.
needs_main_action: review source, execute isolated PostgreSQL fixture/EXPLAIN checks if available, investigate TLS/readiness through authorized infrastructure access and manage release separately. No release action taken here.
