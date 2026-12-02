# Desktop download repair — 2026-12-02

## Scope and decision

Repair the existing Windows ZIP discovery UI without publishing, marking a release stable,
changing the archive/manifest, or reactivating custom bundles/browser automation. New VI/EN
copy is proposed and needs the usual BA wording review.

The inspected service has no independently verified publisher/signing or release eligibility
policy. `authenticode_signed: true` in the manifest is an assertion, not verification.
No explicit scoped beta exception was found. Consequently the NEW website card intentionally
has no enabled ticket/download branch, including when it receives an unexpected
`available: true`. No new secret flag or trust bypass is introduced.

## Implemented behavior

- `/chrome-extension#desktop-downloads` visibly shows the reusable `DesktopReleaseCard`,
  separate from the retired custom bundle. FacebookAccounts links here without claiming
  availability or hardcoding the downloadable version.
- Additive authenticated `GET /api/v1/extension/desktop-release-status` returns only `version`,
  `available`, `sha256`, `checksum_status`, `trust_state`, `status`. Version is validated
  from the manifest; SHA-256 is computed from server archive bytes. No public manifest URL,
  mirror, release notes, private filesystem path, ticket, or publisher assertion is returned.
- Status is missing / checksum_unknown / checksum_mismatch / unverified. Availability remains
  false and trust unverified even when checksum matches and the manifest says signed.
- Existing dashboard `Ctx` membership authorization is preserved for metadata and ticket;
  no owner/admin restriction is added. UI says active workspace member, not administrator.
- Legacy `/desktop-release-meta` retains its original manifest response and fallback contract.
  Existing ticket/release routes and ticket helper retain their original behavior: dashboard
  authorization, velocity/quota checks, audit/commit, HMAC verification, expiry and single-use
  consumption remain in place. The unconditional verification guard was removed. This preserves
  compatibility; it does not mark the legacy release trusted or eligible. The new card never
  requests a ticket or uses a download URL.
- Loading, API error, 401/403, missing ZIP, unknown checksum and unverified signing remain
  visible with a disabled button. Raw API error details are never displayed.

## Offline evidence

Local metadata helper inspected the existing archive without executing it:
version `5.1.0`, checksum matched,
SHA-256 `2fabd1b7016b7504a6402980c1cfdb93c25b52954b46343dec622c8b21bc8bb6`,
`available=false`, `trust_state=unverified`, `status=unverified`.
This establishes byte agreement only. The reported public URL returning HTML was supplied
in the task; no network recheck was performed.

Focused verification commands (from repository root unless noted). Backend, the three
frontend test files and typecheck were rerun for this compatibility correction. Lint/build
entries below are prior repair evidence, not rerun claims for this correction:

- `cd backend && /tmp/adsops-verify-20261128/bin/python -m pytest --noconftest -q tests/test_desktop_download_repair.py`
  — 10 passed after compatibility correction, isolated fake files/context, no database fixtures.
  Covers unchanged legacy metadata/fallback, ticket route guards, actual helper minting and
  release consumption, invalid/tampered/expired/replayed tickets, authenticated additive
  status and unauthenticated rejection.
- `cd frontend && npx vitest run src/test/desktop-download.test.tsx src/test/i18n.parity.test.ts src/test/extension-provenance.test.tsx`
  — 28 passed across 3 files. Actual card tested for no automatic POST, failure/unauthorized
  no leak, all blocked states, consistent version, manifest boolean rejection, and refusal
  to render untrusted URLs or enable a pretend eligible response.
- `cd frontend && npm run typecheck` — passed (`tsc -b`).
- `cd frontend && npx eslint src/components/DesktopReleaseCard.tsx src/pages/ChromeExtension.tsx src/pages/FacebookAccounts.tsx src/i18n/desktopDownload.ts src/i18n/vi.ts src/i18n/en.ts src/test/desktop-download.test.tsx`
  — zero errors; existing `FacebookAccounts.tsx` useMemo dependency warning.
- `cd frontend && npm run build` — passed (`tsc -b && vite build`, 2306 modules).
  Vite warned that the existing runtime `/config.js` script is not a module.
- `cd backend && /tmp/adsops-verify-20261128/bin/python -m ruff check app/api/v1/routers/extension.py app/services/ip_shield.py tests/test_desktop_download_repair.py`
  — passed after correcting import order.
- `git -c core.whitespace=cr-at-eol diff --check` — passed, preserving existing page CRLF line endings.

## Acceptance gates still open

1. Use an available Windows compiler/toolchain for a reproducible build; do not claim this
   existing ZIP was rebuilt here. No Windows compiler or signing verification was available
   in this Linux-only offline task; no packaged executable was modified or run.
2. Independently verify Authenticode status and expected publisher for every executable to
   be distributed, tie verification to the exact ZIP digest/version, and assess the release
   content against the retired automation/credential-handling requirements. Matching an old
   manifest hash alone must never approve that content or classify it as stable.
3. Before enabling the NEW card, establish a reviewed server eligibility policy based on that independent evidence, with
   fail-closed handling of replacement, missing evidence and changed bytes. This task does not
   impose a new blocking policy on existing clients. No manifest
   boolean, public URL or generic feature flag may substitute for it.
4. Only after those gates, implement the enabled click path: explicit user click POSTs to
   the existing `/api/v1/extension/desktop-download-ticket`, then strictly validates the
   returned relative path to the same configured backend `/api/v1/extension/desktop-release`
   endpoint. No external/protocol-relative redirect, bearer token in URLs, or ticket leak.
   Pin eligible-only click, no automatic POST, ticket failure and hostile URL tests then.
   That success-path test is intentionally not claimed in this blocked implementation.
5. Authorized Windows acceptance must test the resulting archive and actual download
   content/type without re-enabling retired automation. Live URL, provider, DB and download
   acceptance were not exercised. No CI-green, publish, deploy or stable-release claim.

No network, installation, stack, commit, push or deploy was performed. Existing `.vibe`
changes were preserved. The temporary frontend dependency symlink is removed after checks.

## Exact changed paths

- `backend/app/api/v1/routers/extension.py`
- `backend/app/services/ip_shield.py`
- `backend/tests/test_desktop_download_repair.py`
- `frontend/src/components/DesktopReleaseCard.tsx`
- `frontend/src/pages/ChromeExtension.tsx`
- `frontend/src/pages/FacebookAccounts.tsx`
- `frontend/src/i18n/desktopDownload.ts`
- `frontend/src/i18n/vi.ts`
- `frontend/src/i18n/en.ts`
- `frontend/src/test/desktop-download.test.tsx`
- `docs/DESKTOP_DOWNLOAD_REPAIR.md`
