# Desktop candidate release validation

Prepared 2026-12-03 against source `3d23a1e724169454f225cdbc23fee0fec39e3616`.
The new workflow has not been run on GitHub Actions. Windows build, packaging,
Authenticode and GUI results remain unverified until measured there.

`.github/workflows/desktop-windows.yml` prepares an **unsigned experimental CI
artifact**, never a stable release. It runs on manual dispatch and desktop source
pushes (excluding generated output), with a 20-minute Windows job, .NET SDK
8.0.428, Node 22 and at most two MSBuild workers for desktop publish. Manual
dispatch becomes available once the workflow is on the default branch. Hosted
Windows runner availability and repository Actions permissions have not been checked.

The job gates upload on:

- `npm ci`, Desktop UI tests, typecheck, build and Python ZIP packaging.
- Portable AuthContracts and GroupsContracts; these do not prove GUI login.
- Self-contained Windows x64 WPF publish into runner temporary storage.
- PE metadata/resource reading that compares the embedded UI ZIP byte-for-byte
  with this run's freshly built ZIP, without executing the desktop application.
- Authenticode status `NotSigned` on the app executable. This records unsigned
  status; it does not establish trust for the executable or dependencies.

The artifact and ZIP names include the full source SHA and `experimental`.
`CANDIDATE-WARNING.json` records source SHA, actual file version, run ID, UI and
executable SHA256, unsigned status and Windows GUI `not_tested`. A sidecar records
the ZIP SHA256. Upload retention is three days; repository limits may apply.

The existing csproj version remains `5.1.0`; the Desktop UI package version is
`3.2.0`. Neither is a new release identifier. Choose and bump the actual release
version deliberately before a release; CI does not silently rewrite it.

No signing keys or application credentials are configured. Checkout credentials
are not persisted and workflow contents permission is read-only. Dependency
restore and GitHub artifact upload are the intended outbound CI operations.
The workflow does not invoke the stable publish script, run the desktop app or
legacy `--selftest`, authenticate to providers, touch a database, deploy, create a
GitHub release, promote stable/latest, or overwrite a private/server ZIP.

Remaining release gates: review/push by the main operator, successful Windows CI
results (including NuGet restore and Python launcher availability), interactive
Windows/WebView2 startup and real login/session validation in an authorized test
environment, release version selection, trusted signing and the separately
controlled release publication. The pre-existing private-home candidate was not
read or changed by this work; no claims about its contents are revalidated here.

Local preparation checks: YAML parsing and source assertions for trigger,
read-only permissions, Windows runner, timeout and artifact retention passed;
`git diff --check` passed. The exact embedded-resource C# verifier compiled with
local SDK 8.0.134 (zero errors). NuGet emitted NU1900 because its vulnerability
cache path under the home directory is read-only; vulnerability retrieval was
not verified. This compile check does not validate Windows execution, PowerShell
syntax, SDK 8.0.428 restore or the complete Actions job.
