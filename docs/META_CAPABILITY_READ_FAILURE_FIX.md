# Meta capability read failure presentation

Date: 2026-12-01. Base HEAD verified locally: `2242288`.
Scope: bounded frontend correction; proposed wording is marked “Đề xuất” / “Suggested action”.

## Audit before build

`backend/app/services/meta_real_provider.py:262` returns every capability false when the bounded BM read fails, preserving its failure code. An empty successful read returns `not_configured`. A successful BM read confirms only `list_business_managers`; write capabilities remain false with `not_supported`. `backend/app/api/v1/routers/meta_operations.py:2102` persists the booleans, reason and check timestamp. No backend contract defect requiring a change was found.

`frontend/src/pages/MetaConnections.tsx` interpreted every false as a permission denial, told users to paste a replacement token, guessed missing scopes or BM permissions, and expanded a confirmed BM read into a green claim about accounts, balances and Pixels. These conclusions are not supplied by the capability contract.

## Design and behavior

Reuse `metaReaders.ts` for presentation only. Missing check timestamp or absent boolean is never checked. A true boolean is allowed only with a recorded check and no failure reason, or the provider's documented `not_supported` reason. A false boolean with `permission_missing` preserves explicit denial; `not_supported` means unsupported in this build. Other combinations, including false without a reason and conflicting true-plus-failure data, remain unverified. Allowed badges stay neutral.

Keep the exact server reason visible without guessing missing scopes or BM repair. Expired vault readers get a proposed reconnect through Settings; expired `business_specific` / `server_default` readers get a proposed operator renewal of that server reader. Unknown sources get a generic source-confirmation proposal. Both dictionaries carry the wording. The exact obsolete DOM translation entries are corrected consistently.

No API, schema, provider, discovery return, BM mapping, credential, authorization or auth verification gate changed. No cross-BM relink, token fallback or new permission. Group and pre-existing working-tree changes were preserved. Main owns any later updates to central docs.

## Verification

Commands from `frontend/` using the existing dependency tree temporarily linked from `/tmp/p1-frontend/node_modules` (no installation):

```sh
./node_modules/.bin/vitest run src/test/u1f.meta-settings.test.tsx
./node_modules/.bin/tsc -b
./node_modules/.bin/eslint src/lib/metaReaders.ts src/pages/MetaConnections.tsx src/i18n/u1f.ts src/i18n/domAutoTranslate.ts src/test/u1f.meta-settings.test.tsx
```

Final results: 86 tests passed (70 existing plus 16 added), TypeScript project build passed, targeted ESLint passed. `git diff --check` passed. New component coverage includes token expiry and five other unavailable-check reasons, explicit permission denial, never checked, neutral verified allowed, unsupported writes with confirmed read, contradictory positive data, both vault source variants, unknown source, disabled authentication verification and English guidance. Existing dictionary key/placeholder parity checks also pass.

The initial test run reported 69 passed and one failed: an old fixture asserted allowed despite having no check timestamp. The fixture now records a check, and its false-without-reason assertion expects unverified rather than denied. A first attempt to append tests used the wrong working directory and made no changes; it was corrected before the final run. Final tests and checks were rerun after the correction.

## Limits and handoff

No provider/network request, live database, credential access, new stack, install, commit, push or deploy was performed. This corrects local UI interpretation; it does not renew an expired credential or establish that the reported connection incidents are resolved. Credential renewal and a later authorized check remain necessary for any actual `token_expired` connection. No claim is made that all ten failures are fixed. The temporary dependency symlink is removed after validation.
