# Desktop follower invite: layer 1 evidence

Scope: existing `RunNativeUiAutoInviteForPageAsync` completion/diagnostics and
`PAGE_INVITE_FOLLOWERS_OK`. Selectors, windows, clicks, checks, scanning, attempts,
frequencies, permissions and the executor are preserved. No provider/network added.

Stages: opening, waiting_ui, modal_visible, attempted_send, unverified, failed,
cancelled. Attempt counts mean attempted send control invocations, never recipients or sent
invitations. Completion and client events remain unverified, regardless of source.
Timeout/UI exceptions fail; cancellation is explicit. Runtime warnings contain
fixed codes, stages and counts only; no raw exceptions, names, URLs or credentials.
Historical total is unchanged and labelled `legacy_unverified` in these warnings.
Existing other UI surfaces and unrelated silent-runner totals are outside this patch.

Uncertain completion never zeroes pending or acknowledges queue completion. Existing
UI-observed pending values remain observations, not confirmed remaining counts.
The existing invite queue is paused for manual verification; no queue framework is
changed. Pause does not add a persistent per-item failure state or prevent a person
from resuming. No sender response is observed or claimed.

Portable contracts: `desktop/tests/FollowInviteContracts` covers stage mapping,
action counts, unknown verification/pending, client events, timeout, exception,
cancellation and unchanged legacy totals. **NOT RUN**: no OS sandbox supplied;
no build, target tests, application launch, runner execution or send performed.
Main must review and execute contracts in an OS sandbox before runtime claims.
