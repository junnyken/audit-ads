# Groups slice 1 — local review artifact

Implemented 2026-11-30; requested baseline ebd2e20. Proposal plan left unchanged.
Open `docs/mockups/groups/index.html` directly as a local file; no server required.

- Both `own_admin` and `other_joined`, selected category carried between screens.
- Separate registry, rules, draft-check and state pages; Page invites stays separate.
- Fictional data/contact (`example.invalid`), visible DEMO and awaiting wording review.
- Empty/error/denied/unknown/no approved rules; denied renders no Group record.
- Draft outcomes are explicitly fixed UI fixtures, NOT calls to the Python engine.
- Local installed Be Vietnam Pro/system fallback; existing email mockup palette,
  bordered cards, focus outlines, responsive layout. No external assets/libraries.

Pure engine: `backend/app/services/group_content_rules.py`.
Contract: `Rule(rule_id, severity, terms, mode='whole_word', exceptions=())`;
`check_draft(text, tuple_of_rules, approved=True|False|None)` returns immutable
`CheckResult(status, matches, matcher_version)` with IDs, severities and counts only.
Approval is external evidence supplied by caller, not provider/DB or a two-person policy.
Absent approval, empty rules or blank text => `not_checked`.
Otherwise block wins over warn; no matched rules => `no_matches`, no safety claim.
NFKC + casefold + NFC; Vietnamese marks retained; whitespace collapsed per sentence.
Sentence boundaries are `. ! ? 。 ！ ？ CR LF`; terms must stay within one sentence.
Exceptions use their own rule's match mode and suppress only that rule in that sentence.
Whole-word boundaries use Unicode letters/marks/numbers/underscore; substring is explicit.
Counts include overlapping literal matches and sum across terms; IDs sorted deterministically.
Limits: 20,000 input/normalized characters, 100 rules, 20 combined terms/exceptions
per rule, 120 characters per term/ID. Definitions use frozen dataclasses and tuples.
Rejects blank/malformed/duplicate definitions, controls (except tab/CR/LF whitespace),
format/bidi/zero-width characters, variation selectors and selected invisible fillers.
No user regex, network, raw draft persistence/logging, numeric score or provider.
Audit: preflight_copy_rules uses fixed internal regexes and CampaignDraft models;
its model coupling and fixed vocabulary do not fit independent authored Group rules.

Files added: seven files under `docs/mockups/groups/`, the engine, its standalone
unit test and this report. Existing dirty files and implementation plan not edited.
No new API, DB, migrations, dependencies, deployment, stack, commit or push.

Exact verification commands (run from repository root):
```sh
env -i PATH=/tmp/adsops-verify-20261128/bin:/usr/bin:/bin PYTHONPATH=backend DATABASE_URL=sqlite:////tmp/groups-slice1-unused.db /tmp/adsops-verify-20261128/bin/python -m pytest --noconftest -o addopts= backend/tests/test_group_content_rules_standalone.py -q
/tmp/adsops-verify-20261128/bin/ruff check backend/app/services/group_content_rules.py backend/tests/test_group_content_rules_standalone.py
node --check docs/mockups/groups/mockup.js
node /tmp/groups-slice1-ui-check.cjs
```
Results: pytest **23 passed in 0.11s**; Ruff **All checks passed**; JS syntax exit 0.
DOM-stub smoke passed both categories, five result fixtures, missing approval and
five states. Temporary smoke script is `/tmp/groups-slice1-ui-check.cjs`.
An inline stdlib HTMLParser check passed local link/asset existence across five pages
and checked absence of outbound resource/storage calls. No browser runtime verified.
Initial test failure was an incorrect combining-accent expectation: NFC changes the
last letter, so substring also changes. Corrected test uses a noncomposing mark.

Remaining: main review, wording review, real browser/layout review; then separate
DB/API/authorization/approval-evidence wiring and integration tests. Current matcher
is literal text only; cannot infer semantics, obfuscation, image/video or platform decisions.
