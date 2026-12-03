# DESKTOP-P0 — Session evidence and safe auth diagnostics

ID: DESKTOP-P0. Parent: desktop upgrade, P0 only. Author: implementation agent. Date: 2026-12-02.

## Context / audit before build

User authorized source changes only for WPF/WebView2 authentication state and safe 422 diagnosis. Baseline HEAD: 1c4bb47. Audit: [confirmed gaps](AUDIT_BEFORE_BUILD_DESKTOP_P0.md). Existing artifact findings: [2026-12-02 report](DESKTOP_ARTIFACT_VERIFICATION_2026-12-02.md); this patch does not change or reverify any distributed EXE/ZIP.

WebShell previously projected JWT presence as login; Settings showed green, failed login had already replaced email/backend configuration, and ExtractDetail could echo raw response data. Existing login payload already uses the correct email/password/replace_oldest_device fields. Masked password dots prove nothing about its length. Backend core/errors.py emits validation at error.details.errors, with loc/type/msg.

## Goal / success criteria

Stored JWT, cached device rows and failed login must never become current-session verification evidence. Auth diagnostics must not expose response secrets or infer a missing validation cause.

## Constraints / scope

Reuse existing login, auth/me, sync and session controls. No backend/schema/provider changes, new credentials, logging of entered values, automation, invitation, cookie, Turnstile or device-cap bypass. Existing encrypted saved-password behavior is unchanged. No package install, manifest/version change, ZIP packing, commit, push or deploy. Group/P1 remains excluded.

## Design choice / new state and contract

- AuthSessionState holds process-local stored_unverified/authenticating/verified/expired/offline evidence bound to the exact token/backend/email and checked user/workspace identity. It never decodes JWT claims as evidence. Startup/restored/replaced tokens require verification. Auto-refresh drops verification until another auth/me succeeds.
- Successful auth/me verifies the authenticated server identity and records UTC lastVerifiedAt. Other successful requests do not manufacture that timestamp. Failed checks preserve the last actual verification time; logout/context replacement clears it. 401 expires the session; network failure removes live styling even in optional sync catches. Existing backend auth/me uses authenticated Ctx; no separate session-id field is invented.
- Manual login uses a temporary candidate client and validates auth/me before replacing config/token. Rejected attempts leave the old session/config intact, with last login failure displayed independently. Changed identity clears the existing cloud display collection set before syncing new data.
- C# DTO exposes authStatus/lastVerifiedAt; isLoggedIn now means verified. TS bridge fails closed when an old host omits evidence. Settings labels unverified session rows as cached and gates revoke controls in UI and host. Stale success copy is hidden when no longer verified.
- SafeApiError reads only the real validation envelope. It emits fixed login/me route, HTTP status, canonical hex/UUID request ID, and known body field/type pairs. Allowlisted fields: email/password/replace_oldest_device/turnstile_token. No input/ctx/msg/raw JSON is displayed; unknown/malformed/missing 422 details stay generic. Non-auth API response semantics are preserved. Only typed safe auth failures may be echoed by the login catch.

## Changed files

C#: AuthSessionState.cs, SafeApiError.cs, AdsOpsApiClient.cs, MainWindow.cs, MainWindow.WebShell.cs, DesktopWebUiBridge.cs. UI: types.ts, lib/authState.ts, lib/bridge.ts, views/SettingsTab.tsx. Tests: desktop/tests/AuthContracts and frontend/src/test/desktop.authState.test.ts. Documentation: this report, audit, and narrow FEATURES/ARCH/API/TEST_LOG references. No API or DB migration.

## Tests / actual results

Temporary dependency symlinks used /tmp/p1-frontend/node_modules and were removed afterwards. No installs. Commands executed from repository root unless noted:

| Command | Result |
|---|---|
| `cd frontend && /tmp/p1-frontend/node_modules/.bin/vitest run src/test/desktop.authState.test.ts --config /tmp/p0-vitest.config.mjs` | 6 passed. Temp config: `export default { test: { environment: 'node', maxWorkers: 1, minWorkers: 1 } }`. |
| `/tmp/p1-frontend/node_modules/.bin/tsc --noEmit --strict --skipLibCheck --target ES2020 --module ESNext --moduleResolution bundler desktop/DesktopUi/src/lib/authState.ts` | Passed; helper and its DTO types only. |
| `cd desktop/DesktopUi && ./node_modules/.bin/tsc -b` | Failed: incompatible React types in borrowed Radix dependency trees (ReactNode/bigint and component props errors). Full UI compile is unverified. |
| `cd desktop/DesktopUi && ./node_modules/.bin/vite build --outDir /tmp/adsops-p0-ui-dist` | Failed: borrowed lucide-react has no Chrome export required by existing OverviewTab. No packaging step run. |
| `dotnet run --project desktop/tests/AuthContracts/AuthContracts.csproj` | Exit 127: dotnet not found. No C# compilation/runtime pass claimed. Harness has no external packages and covers identity/context substitution, logout, offline/401, timestamps, failed-candidate preservation, malicious response secrets, unknown fields/types, absent details and request ID filtering. |
| `git diff --check` | Passed after preserving original line endings on untouched C# lines. |

Initial Vitest attempts failed to resolve local vitest/PostCSS dependencies before adding the temporary frontend dependency symlink and using the isolated node config. Those failures are not counted as passes.

## Live verification / remaining limits

No live API, provider, database or Windows WPF/WebView2 execution. C# privacy/state contracts are written but unexecuted. Full desktop UI typecheck/build and Windows startup/login/failure/offline/401/logout/reopen acceptance remain required before any release. Existing private ZIPs, embedded webui_bundle.zip, release manifests and versions remain untouched. This is a source patch, not a rebuilt desktop release.

Vietnamese status/error wording is a scoped proposal following existing hardcoded UI style; business acceptance is still needed. No global wording rewrite. Next P1/Group work may be proposed separately and has not started.
