# BM/VIA web — scoped P0 audit and P1 implementation

2026-12-07. Baseline HEAD: `7431f55a30af089150a8f1aa8dfd5885b4ece372`.
Owner explicitly authorized scoped P0 + web P1 only; desktop P2 belongs to another worker.
This file replaces the shared audit path for this assignment; existing plan and central docs stay untouched.

## Before build — source evidence

- Read CLAUDE.md, MINI_SPEC_PLAYBOOK.md relevant scope/report/guardrails, plan P0/P1,
  relevant FEATURES/ARCH/API/TEST_LOG excerpts, frontend and security execution guidance.
- `Accounts.tsx` groupedRows originally used BM names / VIA labels as Map keys; rendering
  also used the title as React key. Duplicate labels could merge distinct identities and
  repeated identity entries could duplicate account rows (`frontend_UX`, `testing`).
- `lib/types.ts` AdAccount exposes business_manager_id, personal_account_reference_id;
  FacebookIdentity exposes id and label. ARCH F1 describes derived direct + BM memberships.
  Names are display metadata, not evidence of identity (`data_model`, `vocabulary`).
- Input is the current API page after existing client filters. Group counts are page-local;
  account total/pager/filter requests are unchanged. BM/VIA options still cap at 200: follow-up.
- Client grouping intentionally retains trimmed client-name semantics and original membership.
- Initial dirty manifest: .vibe checkpoint/report; backend extension.py/ip_shield.py and
  standalone retired-extension test; desktop ExtensionProvisioner.cs, obj/bin artifacts;
  extension service-worker/test; extension artifact doc; approved plan. All excluded from this patch.
  No desktop, backend, extension, generated tsbuildinfo, migration, auth or provider changes.

## Choice and compatibility

Pure helper returns [title, accounts, stableGroupId]; render consumes the original first two
positions and uses the third for React identity. Exact IDs group despite label changes;
first nonempty label in page order wins. Duplicate titles gain an ID suffix only when needed.
No label is converted to an ID. Missing IDs use (kind, account.id, identity index), so two
unknown VIA entries on one account remain separate unresolved groups by plan policy.
Each BM/VIA group deduplicates account.id; distinct VIA memberships remain intact.
Fallback personal_account_reference_id applies only when the identity list is absent/empty,
matching the previous source precedence. Client grouping remains name-based (legacy behavior).
New page-scope VI/EN copy is a wording proposal implemented under the explicit P1 scope.
No endpoint, DB, enum, persistent state, dependency or design-system changes.

## Verification and limits

Tests authored in `frontend/src/test/accountGrouping.test.ts`; **NOT RUN**.
Test/build/typecheck/lint execution deferred to main's compliant Windows/web CI sandbox:
security-audit Universal execution safety requires OS-enforced network/environment/filesystem
and resource isolation; no compliant target-execution sandbox was supplied here.
Static `git diff --check`: PASS (exit 0); new-file whitespace checked separately.
No runtime, browser, network, live DB or registry completeness claim.
UI review is source-only: existing tokens/table/controls/loading/empty/error/partial/auth handling
remain in place; focus, keyboard, responsive and visual behavior await permitted verification.
Scoped P0 does not certify desktop pagination/cache, backend uniqueness/import or production.
Rollback: revert only the six owned files; preserve all pre-existing dirty work and plan.
