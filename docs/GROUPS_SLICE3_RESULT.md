# Groups slice 3 — frontend source result

Local source implementation only. No runtime, browser or deployment evidence.

## Scope and files

6 new files:
- `frontend/src/pages/Groups.tsx`
- `frontend/src/lib/groups.ts`
- `frontend/src/i18n/groups.ts`
- `frontend/src/test/groups.test.tsx`
- `frontend/src/test/groups-i18n.test.ts`
- `docs/GROUPS_SLICE3_RESULT.md`

4 existing files minimally integrated: `frontend/src/App.tsx`, `frontend/src/components/shell/nav.ts`, `frontend/src/i18n/vi.ts`, `frontend/src/i18n/en.ts`. Dictionary registration follows the existing language dictionary spreads; the i18n barrel needs no change. Existing source line endings retained; new frontend files use CRLF.

Unrelated Fanpage source/tests, honestOperations, API/ARCH/FEATURES/TEST_LOG, security files, backend and slices 1/2/plan/mockups were preserved. No commit/push.

## Brief and design

Internal operational tool, OWNER/ADMIN audience; primary tasks are registry metadata, manual rule revisions and deterministic text checks. Existing React/Tailwind tokens, Button, AlertDialog and Lucide only; no dependency, CSS, font, chart or external asset added. Vietnamese/English dictionaries have matching keys; all new wording is proposed, with a visible `[ĐỀ XUẤT — chờ duyệt]` notice. Applied the requested `/home/coder/.claude/skills/ui-ux-resource-navigator/SKILL.md` using existing local registry/rules/draft-check/state mockups as references. No external resources were fetched.

Source audit stayed within the Group contract and integration patterns, but **exceeded the requested <=12-file read budget**: 23 existing repository files were read wholly or in bounded sections, plus focused searches. Some combined command output was truncated; follow-up bounded reads checked the needed signatures. This is a process limitation, not a claim of a repository-wide audit.

## Behavior and contract

- `/groups` route with OWNER/ADMIN-only sidebar item and page gate; unsupported roles make no Group GET. Backend authorization remains authoritative; no assigned BUYER support or fake eligibility endpoint.
- Paginated collection with archive filter and clearly labeled ownership filter on the current page. Both own-admin and external classifications, unknown ownership, independent membership and manually declared role/source/time are supported. Optional responsible-member UUID uses the backend validator; no team-directory lookup is invented.
- Create requires numeric identity plus exact canonical URL supplied by the user. No URL fetch or normalization claim. Metadata updates send only the eight allowed metadata fields, never a Group response object or workspace scope.
- Shared quoted Group `If-Match` on PATCH metadata, archive, create/edit revision and approve. Draft-check is the actual read-only POST endpoint and has no invented precondition. GET uses the existing API client's default timeout; mutations have no automatic retry.
- Query caches and component state are scoped by workspace, actor and role. Per-action pending guard blocks duplicate writes. Successful writes invalidate Group queries and explicitly GET detail plus revisions before reporting readback. Readback failure is an error, not success. Conflict asks for explicit reload; forms stay intact on errors and are disabled until reload/new selection. GET 403 hides stale records.
- Archive uses the existing accessible AlertDialog, names the Group and explains retained history and loss of editability. No delete, restore or operational automation.
- Revision history displays returned sequence/state/hash/approval metadata and rule fields. Approved revisions have no edit/approve action. New/editable drafts use explicit rule ID, block/warn severity, whole-word/substring mode, newline-separated terms and sentence-local exceptions. Saving drafts and approving saved revisions are separate actions; no autoapproval. New drafts retain the active approved pointer until backend approval.
- Backend validation remains authoritative for bounded rules and canonical rule IDs. Empty optional exception lines are omitted. No raw JSON editor or invented attestation/audit-history endpoint.
- Draft-check sends current text to the backend; no local matching or fixture success. Results show only status, returned rule IDs/severity/counts and version/hash metadata, never echoed submitted text. Missing approval, archived Group, empty input or failed checks remain unverified. No success styling or Facebook-approval claims. Text, selected Group, rule-editor changes and aggregate-version changes discard old results.
- Includes loading/empty/error/denied/archive/conflict states. Existing data during refresh is accompanied by loading state. Reload is explicit; edits are not silently overwritten after a failed write.

## Verification

Focused checks only, using the pre-existing `/tmp/p1-frontend/node_modules` through a temporary symlink when absent. No network installation, live API/provider, server, browser automation, new stack, database or migration.

Commands run from `frontend`:

```sh
./node_modules/.bin/vitest run src/test/groups.test.tsx src/test/groups-i18n.test.ts
# 2 files passed; 16 tests passed (15 website/client cases + 1 dictionary case).
npm run typecheck
# tsc -b: exit 0.
./node_modules/.bin/eslint src/pages/Groups.tsx src/lib/groups.ts src/i18n/groups.ts src/test/groups.test.tsx src/test/groups-i18n.test.ts src/App.tsx src/components/shell/nav.ts src/i18n/vi.ts src/i18n/en.ts
# exit 0; no warnings/errors.
npm run build
# exit 0; Vite built successfully in 17.54s.
```

Focused tests exercise actual create/edit/archive/save-draft/edit-draft/approve/check button paths and exact API bodies/quoted headers; independent revision creation client coverage; returned warn/block/not-checked states; stale check reset after text editing; immutable approved revisions; failed checks with retained input; errors 403/409/500 with no false success or automatic retry; denied buyer with zero GET; denied GET with no record display; new-rule form serialization and empty optional exceptions; read-back Group version advancing 4 -> 5 before approval, independently of revision version; both language registrations/key parity and proposed-wording notice.

Initial typecheck/build attempts failed on a test-only Testing Library `exact` option; removed that unsupported option, then reran checks. The first shell attempted unavailable `python`; all actual file-writing scripts subsequently used the available `python3`. Neither failure is presented as a pass.

`git diff --check` passed for the four integration files. Those files contain only 7 added lines total. No pre-existing source file was reformatted. New page is 149 lines; no component exceeds the requested 350-line split threshold.

## Limits

- No manual viewport, contrast, keyboard/focus, screen-reader or real browser/runtime verification. AlertDialog behavior is inherited from the existing primitive; component tests run in jsdom.
- No integration with a running backend or PostgreSQL. Backend tests were not rerun; slice 2's reported 49 tests are separate evidence and are not added to frontend counts.
- No dedicated audit/attestation endpoints, buyer scope, member directory, provider verification, image/video/semantic evaluation, autojoin, invite, posting or follower actions.
- No deployment/migration or other production action taken or required for this source-only task. Operational release checks remain outside this authorization.

Temporary dependency symlink created by this task was removed after verification. No server/preview/route was started, so no running service cleanup was needed.
