# Follow UI diagnostics refinement

Scope: diagnostics only, based on the reported opening → waiting_ui → cancelled trace
with zero attempted send actions. This does not establish that the sender works.

The launch message is fixed text: attempt started, result unverified. It includes no
Page/Via/profile name, URL, credential, recipient list or DOM/exception text.
Existing window, root/element availability, absent invite anchor and modal observations
map to allowlisted codes: WAITING_WINDOW, UI_UNAVAILABLE, SECTION_NOT_OBSERVED and
MODAL_VISIBLE (each prefixed FOLLOW_INVITE_). No new UI probes or actions are added.
Cancellation keeps FOLLOW_INVITE_CANCELLED and the last observed cause in
last_observation; an unobserved cause remains FOLLOW_INVITE_OBSERVING.
Repeated identical evidence is suppressed; each run logs at most 24 nonterminal
snapshots. Terminal snapshots remain reportable even after that limit.
Verified sent and pending remain unknown; attempted actions and legacy unverified
counts retain their existing meaning. Existing executor behavior, retries, selectors,
Like actions and BuildPageAutoInviteUrl are unchanged.

Validation: source-authored FollowInviteContracts cases cover allowlisted stage/code
mapping, rejected stages, repeated observations and cancellation retaining the last
cause without verified counts. Tests/build were NOT RUN: the requested security-audit
OS sandbox worker policy is absent here. Windows CI validation remains outstanding;
no claim is made about runtime behavior or successful sending. Static diff checks only.
