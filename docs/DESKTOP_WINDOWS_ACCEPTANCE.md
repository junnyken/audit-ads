# Windows acceptance — desktop download gate

Audience: AdsOps Windows release operator.

## Current package: not accepted as a stable release

On 2026-12-02 main installed osslsigncode 2.8 from the OS package repository and inspected the existing executable without executing it. This supersedes the earlier tool-unavailable limitation, not the remaining Windows-runtime limit.

`osslsigncode verify -in AdsOpsDesktop.exe`:
- Embedded and calculated Authenticode SHA-256 digest match: `F262B2F47E948D75E9DA318A08D14738827CD58EE898BDCFB2F6F8A0232A75C8`.
- Verification exit 1: self-signed certificate; no trusted chain under default system trust.
- Timestamp unavailable.
- No trust store was modified. No certificate was explicitly trusted to turn verification green.

Digest agreement is verified; public publisher trust, Windows trust/revocation policy and source-to-artifact parity remain unresolved. The existing signing script only throws on HashMismatch in its PFX path and offers self-signed signing; this does not constitute a stable-release verification gate. Do not use self-signed enrollment, SmartScreen bypass or disabling antivirus as a shortcut.

## Read-only Windows preflight

New script `desktop/scripts/Test-AdsOpsRelease.ps1` checks the independently approved executable hash, Valid Authenticode status, exact approved publisher subject and presence of a timestamp certificate. It does not sign files, import certificates, change policy or launch the executable. The script has NOT been executed here (no PowerShell/Windows environment).

```powershell
.\desktop\scripts\Test-AdsOpsRelease.ps1 `
  -ExePath '<path-to-reviewed-executable>' `
  -ExpectedSha256 '<independently-approved-64-character-exe-sha256>' `
  -ExpectedPublisherSubject '<independently-approved-publisher-subject>'
```

The current EXE hash is `bd57a57e2f4d4a641aa127331c20ceaf4a39701e6e7a450ea6a40f1da8d46e56`; recording this hash is not approval of the publisher or contents. Current artifact is expected to fail the stable preflight. A timestamp certificate being present is not a substitute for verification performed by Windows Authenticode policy.

## Windows click-through, after preflight and release-content approval

Record Windows version, exact executable hash, app version, date/operator and pass/fail/not-run for each:

1. Extract reviewed ZIP to a new empty directory. No scripts from untrusted archives executed.
2. Run as ordinary user; app opens without requiring protection bypass. Confirm displayed version.
3. Sign in through the legitimate product login; no token injection. Confirm workspace/role and API origin.
4. Read supported registry pages and verify values against the web app without changing provider data.
5. Test unavailable/offline API: bounded wait, clear error, no invented success; restore connection and retry.
6. Test only supported local buttons. Do not run retired browser automation, follow invites, account rotation, cookie/session handling or provider writes.
7. Close/reopen; confirm documented settings persist and no unintended task or listener remains.
8. Verify logout/revoked session cannot keep accessing protected data.
9. Verify updater rejects a changed artifact and handles unavailable update metadata; do not install an unverified update.
10. Record all skipped/failed items and keep new website download blocked until actual results and artifact provenance are reviewed.

No Windows execution, reproducible build, timestamp signing, CI, commit, push or deployment was performed by this acceptance preparation.
