# Desktop release script hardening

Code-only change; no build, signing, executable launch, artifact publication,
network call, installation, credential change, or trust-store change was performed.
Existing ZIPs/manifests, download UI, backend code, and Test-AdsOpsRelease.ps1
were preserved. Windows acceptance remains deferred.

Changed files:
- desktop/scripts/publish-release.ps1
- desktop/scripts/Sign-AdsOpsRelease.ps1
- scripts/check_desktop_release_safety.py
- this document

Stable publication requires ADSOPS_SIGN_PFX_PATH (and password if needed), plus
an independently approved exact publisher subject through
-ExpectedPublisherSubject or ADSOPS_EXPECTED_PUBLISHER_SUBJECT. There is no
publisher default inferred from the certificate. No approved publisher or
usable signing credential was established by this work. An approved enterprise
trust arrangement may already exist; purchasing a certificate is not assumed.
The helper checks current certificate validity/private key, chain validation
with online revocation, HTTPS timestamp service, and Valid signing status.
Test-AdsOpsRelease.ps1 is reused for hash, exact publisher, Valid Authenticode
status and timestamp presence. UnknownError and unsigned fallback cannot pass
stable publication. Platform trust is used without adding trust roots; this
is not an independent audit of the Windows trust store or timestamp policy.
The default HTTPS timestamp endpoint still requires validation on actual Windows.

Existing -UseLocalOrgCert remains an explicit development-only helper option,
mutually exclusive with PFX input. It may create a development signing certificate
in CurrentUser/My and export its public certificate, but never imports trust.
Only Valid or NotTrusted with the expected signer thumbprint is accepted in
this local branch; it is explicitly labelled non-stable. Stable publication
never selects this branch. No signing helper was executed during this change.

Build and self-test use a new GUID temporary directory; existing temporary
folders are never recursively removed. The executable is verified before launch
and again against the same EXE hash after self-test. Self-test has a configurable
1–600 second timeout (default 60), kills only its own Process object on failure,
and retains the original required sentinel. That sentinel's coverage may be
stale: its presence is not proof of current Windows acceptance. Process cleanup
does not claim to terminate arbitrary descendant processes. Staging is retained
for inspection/manual cleanup; there is no persistent background service.

Output is only backend/private_releases using the existing backend filenames.
Existing destinations cause failure before build and are checked again before
publication. Unique pending sibling files are copied then moved with the
no-overwrite two-argument File.Move API. Moves are atomic per file where the
filesystem supports this, not transactional across ZIP and JSON. An interruption
or competing writer can leave partial state; inspect both files before recovery.
No existing release is automatically removed, replaced, or rolled back.

Manifest compatibility keys remain version, min_supported_version, ext_version,
authenticode_signed, download_url, mirror_urls, sha256, size_bytes, published_at,
and release_notes. The SHA is for the ZIP. download_url is the private relative
/api/v1/extension/desktop-release endpoint, mirrors are empty, and ticket_required,
ticket_endpoint and metadata_endpoint describe the authenticated ticket flow;
no ticket or credential is embedded. Bounded inspection of extension.py and
ip_shield.py confirmed matching private paths and filenames and the authenticated
metadata/ticket routes. Backend status still returns available=false/unverified;
these script assertions do not enable the website card or establish backend
publisher approval.

Validation: python3 -I scripts/check_desktop_release_safety.py passed 4
standard-library source-contract tests. These inspect selected patterns/order;
they do not parse or execute PowerShell, prove all control flow, or run fake EXEs.
No PowerShell interpreter was available, so no syntax/runtime pass is claimed.
Scoped git diff --check passed. Whole-worktree diff --check reports pre-existing
CRLF/trailing whitespace in the dirty ChromeExtension.tsx and
FacebookAccounts.tsx changes; those were preserved.

Readiness: code hardening is prepared, actual stable release remains blocked
pending approved publisher/credential, real PowerShell parsing and Windows
signature/timestamp/self-test/acceptance checks, and separately reviewed handling
of any existing private release destinations. No actual release was attempted.
