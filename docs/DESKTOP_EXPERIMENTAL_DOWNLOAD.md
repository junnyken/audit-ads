# Existing Windows ZIP: experimental download only

This change makes the existing ZIP available through a distinct authenticated,
explicit-consent download. It is not a stable release, installation, execution,
or Windows acceptance. Browser automation remains retired. No desktop code,
artifact, signing configuration, certificate trust, or legacy API is changed.

Pinned existing package: version `5.1.0`, size `67348469` bytes, SHA-256
`2fabd1b7016b7504a6402980c1cfdb93c25b52954b46343dec622c8b21bc8bb6`.
The repository ZIP was hashed locally and matches this manifest hash.
Self-signed certificate and absent timestamp are documented in
[Windows acceptance](DESKTOP_WINDOWS_ACCEPTANCE.md). Windows execution,
SmartScreen reputation, revocation, source-to-artifact parity, and actual runtime
behavior remain unverified. The requested test must keep screenshot capture
disabled; this download change does not establish that the packaged binary
implements that setting. Stop if SmartScreen blocks execution. Do not disable
antivirus or import a certificate to establish trust.

The additive status field `experimental_download_available` is true only for a
readable artifact, a valid manifest version, and a positively matched checksum.
Stable `available` stays false and `trust_state` stays `unverified`. The UI also
requires matched checksum, valid version/hash and unverified status; metadata
errors, loading, missing bytes, 401/403 and unknown/mismatched checksums block it.
Labels carry `[ĐỀ XUẤT — chờ duyệt]` / `[PROPOSAL — pending approval]`.

Opening/cancelling the existing AlertDialog never requests a ticket or consumes
quota. Checkbox acknowledgment and confirm request the existing authenticated
POST `/api/v1/extension/desktop-download-ticket`. Its actual contract is
`download_path`, `expires_in_seconds: 120`, `canary_id`, `version`, `filename`.
Only the exact backend release path and one bounded base64url/HMAC ticket query
are accepted. The configured API origin (including empty same-origin BASE) is
used; URL claims in metadata are ignored. The browser fetch uses the ticket
only, omits credentials, refuses redirects, times out after 120 seconds and
caps the body at 256 MiB. A blob anchor starts a browser download; no success
message claims installation or execution. Failed or consumed tickets need a
fresh explicit confirmation, never an automatic retry. Ticket details and raw
errors are not displayed or logged. Existing ticket authentication, quota,
expiry and single-use guards are unchanged.

The status hash is a snapshot, not an atomic pin of later downloaded bytes;
operators must keep this existing artifact immutable and recipients should
compare the downloaded SHA-256 with the pinned hash before any Windows test.
No provider call, live database, Windows execution, new stack, deployment,
commit or push is part of this change.

## Local validation

- `DATABASE_URL=sqlite:////tmp/adsops-experimental-unused.db PYTHONPATH=backend pytest --noconftest backend/tests/test_desktop_download_repair.py -q`: 11 passed; dependency overrides and mocks, no database connection or query.
- In `frontend`, `npm test -- src/test/desktop-download.test.tsx`: 34 passed, including consent/cancel, explicit retry, 401/403, hostile paths and configured/default/same-origin API bases. Fetch/navigation are stubbed; no real download is requested.
- `npm run typecheck`, `npm run lint`, `npm run build`: local checks; lint has seven pre-existing warnings outside this change. Vite warns that runtime `/config.js` is not a module.
- `sha256sum backend/private_releases/AdsOps-Desktop-Pro-latest.zip`: matches the pinned hash above.

Initial checks exposed absent local node dependencies and an absent PostgreSQL
driver. Frontend checks reuse an existing local dependency directory via a
temporary symlink (removed after checks); backend uses an unused local SQLite
URL solely to import the app, with no connection. No packages were installed.
