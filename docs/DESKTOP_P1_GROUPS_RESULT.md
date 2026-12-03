# DESKTOP-P1-GROUPS — focused slice / result

Date: 2026-12-02. Parent: Desktop P1, following unfinished P0 auth repair.
Authorization: user explicitly requested P1 now, preserving dirty P0 source; no
commit, push, deployment, provider/network calls, database or artifact generation.

## Mini-spec

Context / audit: reviewed CLAUDE, MINI_SPEC_PLAYBOOK, relevant FEATURES/ARCH/API/
TEST_LOG excerpts, P0 auth docs, actual Groups router/schema/service and
frontend/src/lib/groups.ts. Existing web API already supplies Groups/rules/check;
desktop had no Groups view/client. Gap: frontend UX/API wiring, authorization and
transient draft handling. P0 exclusion of P1 is superseded only for this slice by
the latest explicit user instruction; P0 documents/source are preserved.

Goal: inspect Cloud Groups and check a transient draft from the WPF WebView shell.
Design: reuse existing desktop token classes/Button/Textarea and backend matcher;
one small view, dedicated typed request/reply channel, typed cloud-only HTTP DTOs.
UI resource-navigator checklist applied to source: loading/empty/error/denied,
labels, neutral unknown/not_checked, wrapping and existing focus/token styles.
Visual contrast, Vietnamese font rendering, keyboard and 375/768/1280px checks
remain unverified; no browser or new design resources were used.

Constraints: no local Group DB/cache or matcher; no automation/join/post/follow,
reader/cookie changes; no draft in full-state/config/log. Server authority stays
owner/admin. Host rechecks verified P0 context, current user/workspace and live
/auth/me role before each operation; compares context again after asynchronous
work. Failed authorization/runtime reads in the same context mark the session unverified/offline and
push state to discard the Groups view. Token presence alone grants nothing.

Scope A–E: existing domain DTOs; backend matcher reused; existing API only; desktop
list/detail/rules/draft form plus web fallback; portable C# fake-HTTP and TS tests.
Success criteria: real cloud DTOs flow through host into the view, stale/context-
changed checks are discarded, absent evidence never receives success styling.

## Exact contract / implementation

- GET /api/v1/groups?page=N&page_size=25&archived=exclude; GET /{uuid}; GET /{uuid}/rules.
- POST /api/v1/groups/{uuid}/draft-check with ONLY {text}, maximum 20,000 UTF-16
  code units in this client (conservative for supplementary Unicode).
- Groups DTOs align to backend snake_case, including metadata, Group version,
  revision version/state/rules, check matcher/group/revision/hash and match counts.
- Allowlist: groups_request operations list/detail/rules/check/web; request UUID,
  bounded payload/page/text, parsed UUID path and operation-specific field names.
  No URL/path/method proxy. groups_reply is correlated; abort/timeout/unmount
  removes listeners. Preview never logs the draft through the generic bridge.
- Check response is metadata only. A fresh Group read must match returned Group
  version and active revision (or the precise not_checked reason). Input edits,
  detail reload, navigation/unmount and auth/context key changes clear results.
  There is no background revision subscription; displayed checks are point-in-time.
- No desktop mutation endpoints were added. Create/edit/rules-create/approve/archive
  are intentionally partial/out of scope; an explicit button opens ONLY
  https://adsops-app.vibe.tinhgon.xyz/groups, without bearer or user URL parameters,
  after the same authorization check. Backend mutations require exact quoted
  If-Match: "<GROUP.version>", never revision.version; not implemented in this slice.
- All status output is neutral, including unknown/not_checked/no_matches. Vietnamese
  wording is a scoped proposal pending product acceptance.

## Verification / reproducibility

PASS: /usr/bin/dotnet run --project /tmp/adsops-groups-contracts/GroupsContracts.csproj
--property:NuGetAudit=false --ignore-failed-sources. Temporary net8.0 executable
project includes only desktop/AdsOpsDesktop/GroupsCloud.cs and
desktop/tests/GroupsContracts/Program.cs, no external package references. Fake
HttpMessageHandler checks DTOs/paths, bearer+no-store headers, transient draft,
operation/UUID/size rejection before HTTP and safe 409 without echoed input.
No real API/credentials were used. Project/output stays outside the repo.

PASS: node frontend/node_modules/vitest/vitest.mjs run --config
/tmp/adsops-groups-vitest.mjs src/test/desktop.groups.test.tsx
src/test/desktop.authState.test.ts — 5 Groups + 6 P0 tests. Config uses frontend
root, jsdom, automatic JSX, one worker and @ alias to desktop/DesktopUi/src.
Mocks implement the real chrome.webview typed request/reply listener channel.
Tests cover role/evidence denial, reply correlation/abort, list→detail→check→
metadata readback, clearing on input/error/unmount and stale revision detection.

PASS: /usr/bin/dotnet run --project desktop/tests/AuthContracts/AuthContracts.csproj
--no-restore — existing auth/safe-error contracts still pass.

FAIL: DesktopUi full typecheck with existing local dependency tree borrowed via
TEMPORARY node_modules symlinks to /tmp/p1-frontend/node_modules. React 18/19 type
conflicts in existing Radix components (checkbox/select/scroll-area etc.). No
imports/lockfile were replaced. Symlinks removed after checks. Not a green UI build.
Logs: /tmp/adsops-groups-{vitest,tsc,p0}.log. git diff --check also checked.

## Limits / handoff

10 repo files touched for this slice, under 600 added lines; existing P0 edits
retained. No backend/schema/API changes, local DB, artifact packing or bundle
overwrite. Core docs already dirty for P0 were left intact; this result carries
P1's API/architecture/feature/test delta. No WPF/Windows build, packaged WebView
execution, live auth/Groups integration or native fallback rendering verified.
Host auth/context guards were source-reviewed; portable C# tests exercise the
actual Groups HTTP client, not WPF host execution. This is a partial P1 delivery.
