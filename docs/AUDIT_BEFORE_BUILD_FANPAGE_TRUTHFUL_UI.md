# FP-UI — Truthful existing Fanpage presentation

Author: Codex (source repair requested by user). Date: 2026-11-30. Parent: existing Assets UI.

## Context / goal
Read CLAUDE, MINI_SPEC_PLAYBOOK and relevant FEATURES/ARCH/API/TEST_LOG entries.
Correct confirmed misleading presentation without inventing Group functionality.
User authorizes source repair only: no commit/push/deploy/migration/provider/live DB/new stack.
Preserve pre-existing .vibe dirt. No browser execution or evasion enhancement.

## Audit before build
- frontend_UX/vocabulary: FanpageControlCenter used “Trust %”, invented missing 65/1,
  positive styling, “Via sạch”, safety/checkpoint assurances and LIVE advertising eligibility.
- data_model/API (unchanged): meta_operations.py computes warmup_score as status base
  + capped post contribution + follower contribution + BM contribution (cap 100).
  warmup_posts_count can fall back to 3 for >=50 followers or 1 for LIVE; LIVE itself
  may fall back from registry status. These are not Meta trust or eligibility evidence.
- Group: no management/join route in App.tsx or shell/nav.ts, no matching frontend,
  backend router or extension/src capability in targeted Group/facebookgroup/flgroup/
  join-group search. Desktop retains browse_groups: MainWindow.cs:2501 maps step 11,
  :3167 resolves /groups/feed/; NativeChromeActionRunner.cs:96 registers a navigation
  stop. extension_templates_v29.json contains a feed URL remnant. This is not Group
  management/join support. Group product intent remains ambiguous; not implemented;
  no placeholder menu or new capability added.
- security: FanpageControlCenter still contains legacy Chrome/extension execution,
  cookie warmup/proxy scheduling hooks; desktop template includes session/DOM automation.
  Flagged only; no enablement, enhancement or execution. Capability removal requires scope.

## Design choice / constraints
Reuse React/Tailwind, existing muted tokens, Badge, Lucide, fonts and bilingual i18n.
No assets, charts, endpoint, enum, model, risk score or workflow changes. Keep auth,
handlers, confirmations and true returned counts. Present returned score as internal
(non-percent), explain inferred post counts, show absent/nonfinite values as —.
LIVE and unknown/else must not imply advertising eligibility or account safety.
All proposed business wording carries [ĐỀ XUẤT — chờ duyệt] in both dictionaries.

## Scope
A Domain: unchanged. B Service: unchanged. C API: unchanged.
D UI: FanpageControlCenter plus reusable FanpageEvidence display; bilingual strings.
E Tests: rendered evidence regression and existing i18n parity, typecheck/build.

## Test plan / success criteria
Render missing, zero, 100 and nonfinite values without invented percentages/success.
Preserve backend meaning and i18n parity. Run focused Vitest/typecheck/build using
existing /tmp/p1-frontend/node_modules only, remove temporary symlink afterwards.
No backend change: no backend/DB/provider test needed. No live or browser verification;
viewport/theme/keyboard/contrast review remains unverified, existing design reused.

## Remaining operational issues (untouched)
Runtime spend observability/cadence, backup/restore evidence and database revision parity
remain open: local UI tests do not resolve them. Release stamp read-only inspection:
SystemStatus.tsx displays data.release_version; backend core/config.py defaults release_version
 to unknown. No 594fd1f override added and no expected-HEAD stamp fabricated.
External runtime SHA/schema not verified. Assets.tsx also retains broader proxy isolation
assurances outside this Fanpage slice; flagged for separately scoped audit.
