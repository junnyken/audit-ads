# Desktop artifact verification — 2026-12-02

Audience: AdsOps release operator and product owner.

## Artifact examined

Source: backend/private_releases/AdsOps-Desktop-Pro-latest.zip, analyzed without executing packaged code. ZIP was read using Python isolated mode; its only member was extracted into a new empty directory outside the scripts/source tree. No Windows process was launched.

- ZIP size: 67,348,469 bytes.
- ZIP SHA-256: 2fabd1b7016b7504a6402980c1cfdb93c25b52954b46343dec622c8b21bc8bb6 — matches repository manifest.
- zipfile.testzip(): None (CRC integrity check passed).
- Exactly one ZIP member: AdsOpsDesktop.exe, 165,655,792 bytes.
- EXE SHA-256: bd57a57e2f4d4a641aa127331c20ceaf4a39701e6e7a450ea6a40f1da8d46e56.
- PE signature valid; machine 0x8664 (x64), optional-header magic 0x20b (PE32+).
- .NET bundle marker present. This does not prove the executable matches current source or was rebuilt.

## Signing evidence and limits

PE certificate directory: offset 165,654,216, length 1,576 bytes, within file bounds. WIN_CERTIFICATE length 1,576, revision 0x200, type 2. The embedded PKCS#7 structure can be decoded by openssl pkcs7.

Embedded certificate:
- Subject: O=AdsOps Agency Control Center, CN=AdsOps Pro Community Publisher.
- Issuer: identical subject.
- Not before: 2026-11-16 04:23:23 GMT.
- Not after: 2029-11-16 04:33:23 GMT.
- SHA-256 certificate fingerprint: CF:17:9A:30:30:C1:8F:B3:AE:0E:76:D8:B9:39:87:A3:24:83:85:97:46:58:5D:E8:E7:86:2B:83:59:5A:1F:99.

openssl verify against default system trust failed, exit 2: self-signed certificate (error 18). Thus the manifest field authenticode_signed=true is not evidence of a publicly trusted publisher or Windows SmartScreen reputation. A managed Windows device could have an explicit organizational trust policy, but none was available or verified here.

Generic openssl cms -verify -noverify could not parse Authenticode's content structure (ASN.1 eContent wrong tag). This is a tooling/format limitation and is NOT proof the Authenticode signature is cryptographically invalid. PE Authenticode digest verification, timestamp/revocation verification, Windows trust/publisher policy and source-to-artifact parity remain unverified. No osslsigncode, dotnet, pwsh or wine executable was available in this workspace; only openssl was found. No packages were installed.

## Download-flow regression evidence

Main independently reran:
- Backend tests/test_desktop_download_repair.py with --noconftest, dummy import-time PostgreSQL URL, fake isolated context/files: 10 passed (no live DB).
- Frontend desktop-download, i18n.parity, extension-provenance suites: 28 passed.
- Frontend tsc -b: passed.

Existing metadata/ticket/download API compatibility is preserved by the reviewed patch. New authenticated release-status endpoint and website card expose the verification blocker. No trusted/eligible release is claimed, and no new enabled download success path is implemented.

## Release decision

NOT READY to label this package a verified stable Windows release. Do not advise users to disable SmartScreen, antivirus, certificate checks or enterprise policy. Resolve publisher verification under an explicit release policy, verify actual Authenticode digest and artifact provenance, then run Windows installation/login/backend/button/close/reopen/update acceptance before enabling the new card's download flow. Hash agreement and jsdom tests do not close these gates.

No live API, provider, production database, new stack, signing-policy change, commit, push or deploy was performed for this verification.
