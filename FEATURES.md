# FEATURES

## Current status — 2026-09-12

A one-page picture of what this tool does, what actually runs, and what is blocked. Everything
below is measured, not assumed; anything unverified says so.

### What it is

An internal operations console for running Meta ad accounts: a registry of accounts and the
Business Managers, Pages, Pixels, payment profiles, browser profiles and proxies they depend on;
an evidence-based readiness state; a separate health state; an alert centre; a Chrome extension
that recognises which account an operator is looking at; and a read-only connection to the Meta
Graph API that can now create exactly one kind of thing.

Its governing idea: **missing evidence degrades to `unknown`, never to a guessed positive.** Most
of the defects found in this project have been violations of that rule, not crashes.

### What runs today

| | State |
|---|---|
| Backend on Vibe Host | **Live** — verified 2026-09-14: `/health/live` 200, `/health/ready` `{"status":"ok","database":"reachable"}` |
| Production schema | **Not re-verifiable from this workspace** — the production database is internal-only. Last confirmed **2026-09-12** by a `migration complete` log line naming `0015_a10_3_conn_bm`. The **local dev** database is at `0015_a10_3_conn_bm`, measured 2026-09-14 |
| Frontend on Vibe Host | **Unreachable** — verified 2026-09-14: `audit-ads-app…` and `audit-ads-frontend…` both return the platform catch-all page. "Container answers 200 internally" was measured 2026-09-13 and is **not re-verifiable from here**; the stack has been stuck at `status: "deploying"` since 2026-09-07 |
| Local development | `scripts/dev.sh start` — supervised, self-restarting. Keeper process up **2d 22h**, measured 2026-09-14 (started 2026-09-11 16:42) |
| Tests | **824 backend, 135 frontend** — re-run 2026-09-14 from a **clean clone at `b2f3fd6`** with a fresh venv and `npm ci`: pytest exit 0 (824 collected), ruff 0, `tsc -b` 0, eslint 0, vitest 135 passed / 20 skipped, build 0. `npm run typecheck` is `tsc -b` — plain `tsc --noEmit` compiles zero files here |
| Registry import | **Exercised for the first time 2026-09-14** — re-measured the same day: `business_managers` = 1 (`Quảng Cáo Top` / `1993884657458857`), `ad_accounts` = 2 (`1069545664559001`, `1594590901195302`), both `readiness_status = UNKNOWN`, each with an audit row naming run `8d153a28` and edge `owned_ad_accounts` |
| Real Meta reads | **Working against a live Business Manager** — verified 2026-09-14: two runs each hold 8 ad-account observations (5 owned + 3 client) and 7 Pixel observations. **Reader identity is recorded on one of them, not both**: run `82c251ff` has `adsops-admin` and `authority=ESTABLISHED`; run `8d153a28` — the one the registry import was made from — has **no actor recorded** and `authority=NOT_CHECKED` (correct: authority is only asked of an empty inventory) |
| Real Meta writes | **Capability built, never used** — verified 2026-09-14: `meta_account_creation_batches`, `meta_access_share_batch*` and `meta_pixel_share_batch*` are all 0 rows. See A10.2 below |
| Telegram | **Never sent a real message** — verified 2026-09-14: `notification_deliveries` holds 6 rows, every one `SKIPPED`; no `SENT` row exists |
| Chrome extension | Loaded unpacked in a real browser (2026-09-08, see `TEST_LOG.md`). **"Never published" is not verifiable from this workspace** — no store listing can be checked here |

### What is blocked, and on whom

| Blocked | Needs |
|---|---|
| Frontend reachable in production | Hosting panel: route `audit-ads-frontend.cmc-1.vibenode.matbao.ai` to its container |
| First real ad-account create | Billing confirmed on BM `1993884657458857`, the remaining ad-account slot count, and an explicit approval naming that BM (rule 22) |
| Multi-Business-Manager in practice | A system user created **inside** BM `109796697343603` and its token put in `META_ACCESS_TOKENS_BY_BUSINESS`. The code side is built; partner sharing cannot substitute, because discovery reads the BM node itself |
| A real Telegram message | `TELEGRAM_BOT_TOKEN` in server configuration **and** a separate approval naming a chat (rules 20 and 22) |


### Known limits worth stating plainly

- **A timed-out ad-account create stays `unknown` until a person looks.** Meta has no idempotency
  key for creation and name matching is forbidden here, so nothing can resolve it automatically.
  This is a deliberate choice: an `unknown` that resolved itself would risk a silently duplicated
  real ad account.
- **A discovery describes what one identity could read**, not what a Business Manager holds. The
  same BM returned 4 accounts to an Employee token and 8 to an Admin one.
- **Discovery never writes to the registry by itself.** Importing is one row, one audit record,
  through one service call — either because a person pressed "Add to registry", or (O3) because
  the workspace owner switched a production connection to automatic import and the release enabled
  the discovery sweep. Never from a fake connection, never a restore, never an archive.
- **Readiness and health are separate questions** and neither is a score. Nothing here predicts
  whether Meta will approve or restrict anything.

### Where to look next

`docs/AUDIT_BEFORE_BUILD_A10_3.md` for the multi-BM and authority work, including the live
measurements behind it. `docs/AUDIT_BEFORE_BUILD_A10_2.md` §8 for what the write path does and
which prerequisites remain. `TEST_LOG.md` for what was actually verified and what was not — it
records the failures too, including three separate instances of the same "absence of evidence read
as evidence" defect.

---

Current release: **MINI-SPEC A9 — Team Seats, BM/Ad-Account Assignment & Device Session
Security** (complete, 2026-09-09) — built on **A8 — Bulk Pixel Share**, **A7 — BM + Ad Account Creation & Sharing**,
**A6 — Preflight Compliance Gate** (hidden from nav, not deleted — direction moved on), **A5 —
Chrome Context Extension & Account Workspace Guard**, **A4 Stage A — Deployment Readiness**,
**A3 — Alert Center & Telegram Notification Delivery**, **A2 — Evidence-Based Account Health**
and **A1 — Account Registry & Stability Readiness**.

## O4 (built, never run against live Meta) — stored Meta readers via Facebook Login for Business, encrypted vault

Built 2026-10-27 in this workspace: backend, migration `0018_o4_reader_credentials`, dashboard and
tests. **No live Meta call has been made with this code**, no Meta app or Login configuration has been
set up, nothing was deployed, no Telegram message was sent. The single Design Choice of
`docs/AUDIT_BEFORE_BUILD_O4_USER_TOKENS.md` (§7b), with the owner's decisions in §14 (rules 1/20/40
reworded verbatim, `cryptography` accepted, **System User** Login configuration as the main path, one
`critical` alert per dead credential, `warning` 14 days before expiry, build before the hub live read).

- **Where a reader credential can now live (rule 40):** server configuration, as before, **or** the
  vault — `meta_reader_credentials.encrypted_secret`, Fernet ciphertext written only by
  `core/secret_vault.py` with `CREDENTIAL_VAULT_KEY` from server configuration. It is the only column
  in the schema carrying a credential; it is cleared on revoke. No request body carries one
  (`StrictPayload` unchanged), and no response, audit row, alert, delivery or log line contains one
  (tests grep every one of them for the fake token prefix).
- **Connecting** (owner only): Settings → *Meta reader credentials* → label + Business Manager id →
  Meta's own dialog (`config_id`, no `scope`) → public callback (`state` signed with the vault key,
  10-minute TTL, rate limited by address, always a 302 with a short code) → `GET oauth/access_token` →
  `GET debug_token` with the app token. Refused and **not stored**: another app (`app_mismatch`),
  invalid (`invalid_token`), missing `ads_read`/`business_management` (`scope_missing`), **any**
  `ads_management` (`scope_too_broad`). A stored credential is `pending_verification` until Meta proves
  it can read: for a system user, the declared Business Manager's node **and** `{bm}/system_users`;
  for a user token, `me/businesses`. Then `active`, and the Business Manager's production connection
  is bound (`reader_credential_id`) or created — with O3's switches **off**.
- **Reading:** `resolve_reader` gained a third branch: a connection bound to an `active` credential
  reads with it (`reader_source=vault`) and never with a server token; bound to anything else →
  `vault_reconnect_required`, nothing read, **no fallback**. At Business Manager level the same holds:
  once any connection of a BM is vault-bound, only vault-bound connections may read it.
- **Not observable, with a reason:** `GET /ad-accounts/{id}/spend` and the list's compact spend carry
  `not_observable_reason` (`no_business_manager`, `no_production_connection`, `no_reader`,
  `reader_reconnect_required`, plus `no_external_account_id` / `account_archived`). The Spend tab shows
  the sentence and the reader's label instead of the raw `reader_source`.
- **Watching:** `credential_check_pass` (`--credential-check`; cadence `CREDENTIAL_CHECK_EVERY_N_PASSES`,
  **default 0 = off**, a named release decision): `active` + `pending_verification` credentials, oldest
  check first, ≤ 3 GETs each, stops on `rate_limited`. Meta's verdict maps `190`+subcode to a reason
  (`expired`, `password_changed` 460, `checkpointed` 459, `app_not_installed` 458, `invalid_token`,
  `scope_missing`) → `reconnect_required` + **one** `critical` alert (`AlertSourceType.READER_CREDENTIAL`,
  template `a3-v1-credential`, link to Settings). Expiry within 14 days → one `warning`. User tokens near
  expiry: one `fb_exchange_token` is tried and counted (`renewed` / `renew_not_extended`), never assumed.
  `me/businesses`: a new BM gets a connection; a vanished one raises an `info` alert and is **never**
  archived. A missing vault key fails the run and kills nothing; a *changed* key marks each credential
  `vault_unavailable`. Without the Meta app configured the pass makes no call and records no run
  (System Status keeps saying "never").
- **Owner acts:** check again, reconnect (same Facebook identity only — another one is `user_mismatch`;
  connections keep their `reader_credential_id`), revoke (terminal, reason required; removing the app at
  Meta is a manual step the runbook describes), and switch a connection to another active credential
  that saw its Business Manager (`POST /meta-connections/{id}/reader-credential`) — the system never
  switches by itself.
- **Dashboard:** Settings section (states: loading / empty / error / not configured / not owner / one
  per credential state; `active` is `neutral`, never success styling), reader badge `vault` /
  `vault_reconnect_required` on connection cards with the "also sees this BM" switch, System Status card
  *Meta reader check*. New strings live in `frontend/src/i18n/o4.ts`, all **[ĐỀ XUẤT — chờ duyệt]**.
- **Runbook** `docs/RUNBOOK_META_LOGIN_FOR_BUSINESS.md` (Vietnamese; Meta UI labels [CHƯA KIỂM]).

**Not done / known limits:**

- Nothing has been measured against Meta: T4 (re-exchange extends a long-lived user token), T7 (how many
  portfolios one System User dialog can grant), T10 (does a password change kill a system-user LfB token),
  T14 (does an admin user token read every account), whether `{bm}/system_users` answers to an LfB system
  user token (verification **requires** it — if it does not, every system-user connect stays pending and
  the gate must be revisited). The ≤ 6-GET measurement session (§10.3) needs its own approval.
- No Meta app/config chosen; no env set anywhere; production still has no dispatcher.
- No key rotation; no `appsecret_proof`; revoking at Meta is manual (no DELETE in the transport).
- Overview / Accounts (U1b in flight) do not yet show the reason; only the Spend tab, connection cards,
  Settings and System Status do.

## O3 (built, never run against live Meta) — scheduled discovery and automatic import, read-only

Built 2026-10-27 in this workspace: backend, migration, dashboard and tests only. **No live Meta read
has been made** with this code, the sweep has never run outside the test suite, nothing was deployed,
and no Telegram message was sent. Design A of `docs/AUDIT_BEFORE_BUILD_O3_AUTO_IMPORT.md`, owner
decisions §9.

- **Two switches, two people.** `DISCOVERY_SWEEP_EVERY_N_PASSES` (env, **default 0 = off**; enabling
  it in production is a separate named approval — not given) and, per connection, the owner's
  `auto_discovery_enabled` / `auto_import_enabled` (migration `0017_o3_conn_automation`, both default
  `false`; `PATCH /meta-connections/{id}/automation`, owner only, audited with the real actor, `409`
  for `fake`/`sandbox`). `--discovery-sweep` runs one pass by hand.
- **The sweep** (`run_dispatcher.discovery_sweep_pass`) runs the existing discovery for each automatic
  production connection with a reader, at most once per 24 h per connection, `DISCOVERY_SWEEP_BATCH`
  (5) connections per workspace per pass, stopping a credential's budget on `rate_limited`. Runs are
  `trigger=scheduled_sweep`, `created_by=NULL`; every audit row has `actor_id=NULL` and
  `metadata.actor="system:discovery_sweep"`.
- **Automatic import** (only with `auto_import_enabled`, only from a usable run): each
  `missing_in_registry` ad account goes through the same import a person's click uses, one SAVEPOINT
  and one `meta_discovery.ad_account_auto_imported` audit row each. Already in the registry → untouched;
  **archived but still returned → never imported, never restored**, counted and reported; a uniqueness
  race → `conflict`, the pass carries on. Imported accounts sit under the hub BM, so S1/S2 pick them up
  on the next spend pass. Pixels are counted, never imported. Absence never archives anything.
- **Owning Business Manager** of a client account: the real provider now asks for
  `business{id,name}` (**[CHƯA KIỂM]** on `client_ad_accounts` with the hub's token); kept as
  provenance only (`imported_from_discovery.owner_business_*`), no BM row created. Absent ⇒ "not
  returned", never guessed.
- **Health rule 19** `account_not_returned_by_latest_discovery` (attention, registry 18 → 19), only
  from a **complete** latest production run inside the window; partial/incomplete/unknown never fire it.
- **Storm control:** one summary alert per pass per connection, only when something is new
  (`AlertSourceType.DISCOVERY_SWEEP`, `warning`, template `a3-v1-summary`, ≤ 10 ids); 24 h
  `auto_import_grace` skip for `warning` deliveries of freshly auto-imported accounts, never
  `critical`.
- **Dashboard:** automation switches + `Auto` / `Auto + import` badge on each connection card (switches
  disabled with the reason when the connection is not eligible); `Manual` / `Scheduled` badge and
  "Imported automatically: n" in Discovery History; the account Overview says "Imported automatically
  by the discovery sweep … Shared from Business Manager …". Mocked-API tests only, not clicked through.
- **Owner guide draft** `docs/RUNBOOK_PARTNER_SHARE_TO_HUB.md` (Vietnamese, every Meta menu label
  [CHƯA KIỂM], awaiting BA review).

**Not done / known limits:**

- No live read: whether `business{id,name}` comes back on `client_ad_accounts`, and whether the hub's
  token can read `act_<id>` + `insights` of a client account (if not, O3 imports but S1/S2 report
  `permission_missing` for those accounts — §9 8.2 says record it and move the focus to O4).
- Production runs no dispatcher and the compose `dispatcher` service passes no `META_*`/`SPEND_*`/
  `DISCOVERY_*` settings (unchanged; S1's condition).
- The hub connection does not exist in the rebuilt local dev database; creating it is operations.
- Follow-up found while building: a `production` connection with no reader credential still uses the
  seeded **fake** provider for a manual discovery, and its run is stamped `production`. O3 excludes
  runs read by the fake identity from rule 19; the router behaviour itself is unchanged.

## S2 (built, never run against live Meta) — Meta account status monitoring, read-only

Built 2026-10-27 in this workspace: backend, dashboard frontend and extension, with tests against
the fake provider and fake transport only. **No live Meta read has been made**, nothing was sent to
Telegram, nothing was deployed. Design A of `docs/AUDIT_BEFORE_BUILD_ACCOUNT_STATUS.md`; user
decisions in its §7.

- **Source:** the `account_status` / `disable_reason` codes S1 already stores on every spend
  observation (failed reads included). No new Meta call, no new transport, no migration, no new
  setting. Interpretation through an allowlist (`services/platform_status.py`): documented codes →
  `active`/`disabled`/`unsettled`/`pending_risk_review`/`pending_settlement`/`in_grace_period`/
  `pending_closure`/`closed`; any other present code → `unknown`; no code → "not observed". Only
  `"1"` is ever `active`.
- **Health rules** (registry 14 → 18, all on by default): `platform_account_status_blocking`
  (critical: disabled, pending closure, closed — whatever the observation's age),
  `platform_account_status_pending` (warning), `platform_account_status_unrecognised` (attention),
  `platform_vs_recorded_status_mismatch` (attention, current observations only). A critical signal
  goes through the existing alert/notification path (critical bypasses quiet hours by default);
  returning to `1` closes it with the engine's usual wording, and there is no "recovered" message.
- **API (additive):** `platform_status` on `GET /ad-accounts/{id}/spend`, a compact block on
  `GET /ad-accounts` items and `GET /ad-accounts/{id}`, `platform_status_counts` on
  `GET /spend/summary`, and a block in the extension summary. The list keeps its constant query
  count.
- **Dashboard:** "Meta status" column on Accounts (the old column is now "Recorded status"); a
  second header badge on the account page; Overview tab rows "Recorded status" (was mislabelled
  "Platform status"), "Meta status", "Disable reason", "Observed at"; an "Account status (code)"
  column in the Spend tab history; a "Meta account status" counts card on Overview. Colours only in
  `frontend/src/lib/platformStatus.ts`, and **no state is ever green** (§7, 6.3). "Record Meta
  status in the registry" (owner/admin) opens the existing edit form — pre-selected only for
  disabled/active — and nothing is saved until the person presses Save.
- **Extension 0.3.0:** one "Meta status" line in the popup and side panel (VI + EN), no permission
  change.
- **Extension 0.3.1 (U1e):** popup, side panel and options on the new design system (dashboard token values,
  dark mode by OS, bundled Be Vietnam Pro, inline icons, `lang` follows the language, page-type labels);
  freshness is neutral, never green. No permission change.

**Not done / known limits:**

- Unmeasured until a live read is looked at: whether Meta still answers the node of a disabled
  account, whether `disable_reason` is always `0` while active, whether codes outside the table
  occur, and the meaning of each `disable_reason` (the glosses are read from the names).
- Detection latency is the spend read cadence: with the code default (26 h) a newly disabled
  account is seen within ~27 h of the sweep running; production is to use
  `SPEND_OBSERVATION_STALE_AFTER_HOURS=2` (decided 2026-10-27, **not applied** — production still
  runs no dispatcher and holds no Meta credential as of the 2026-10-26 measurement).
- No filter by Meta status on the Accounts list (the list filters server-side before paging; a
  derived field needs its own design).
- Wording is proposed, awaiting BA review (table in the audit doc §4b).

## S1 (backend built, never run against live Meta) — spend tracking, Meta read-only

Measured 2026-10-26 in this workspace: backend code, migration and tests only. **No live Meta read
has been made** with this code, the sweep has never run outside the test suite, nothing was
deployed, and the frontend is not built yet. Design and decisions: `docs/AUDIT_BEFORE_BUILD_SPEND.md`
(design A, §4b; user decisions §7).

- **Observation table** `ad_account_spend_observations` (migration `0016_s1_spend_observations`):
  append-only, `archived_at`, one row per read including failed reads with `failure_code`. Stores
  Meta's currency, timezone, raw `account_status`/`disable_reason`, raw `amount_spent`/`spend_cap`/
  `balance` strings, the daily insights rows exactly as returned, the requested window, and
  `reader_source` (a name, never a credential). Never `funding_source*`. Never writes back to
  `AdAccount` (`last_synced_at`, `currency`, `timezone` untouched).
- **Provider:** `read_account_spend()` on the real provider (GET `act_<id>` + GET
  `act_<id>/insights`, `time_increment=1`, window = last 8 local days) and on the fake provider
  (answers only what a test staged; unstaged ⇒ `not_configured`, never an invented number).
  `meta_graph_transport.py` unchanged.
- **Who can be read:** external id + Business Manager + a `production` connection for that BM +
  a configured reader. Otherwise `not_observable`. Fake/sandbox connections are not observable.
- **Freshness:** `current` / `stale` / `never_observed` / `not_observable`, never merged.
- **Spend sweep** in the dispatcher, **off by default** (`SPEND_SWEEP_EVERY_N_PASSES=0`), bounded
  (`SPEND_SWEEP_BATCH`), stops a connection on `rate_limited`, records an `OperationalRun`
  (`spend_sweep`) and one audit row per workspace per pass; `--spend-sweep` runs one pass by hand.
  **The first Meta read in the product that was not human-initiated** (O3's discovery sweep is the
  second) — enabling it in production needs the owner's separate approval (not given).
- **Health rules** (registry 10 → 14, category `spend`): `spend_observation_missing_or_stale`
  (attention), `spend_change_vs_baseline` (warning; ±50% vs median of ≥5 complete days **and** ≥
  VND 500 000 / USD 20; other currencies never fire), `spend_cap_approaching` (warning, ≥90%,
  **seeded disabled** until the first live read confirms the units), `spend_currency_mismatch`
  (attention). Facts come from stored observations only, so "Recalculate health" still contacts no
  platform. Today's incomplete day never feeds a rule.
- **API:** `GET /ad-accounts/{id}/spend`, `GET …/spend/observations`, `POST …/spend/refresh`
  (owner only, one read, audited), `GET /spend/summary` (per currency, `complete:false` when an
  account is missing, no grand total). Shapes in `API.md`.

**Not done / known limits:**

- No live read: units of `amount_spent`/`spend_cap`/`balance`, whether insights omit a no-delivery
  day or return a zero row, the `time_range`/`time_increment` parameter behaviour, rate-limit
  headroom and whether Graph `v21.0` is still served are all **unverified**.
- Consequence worth knowing before deploying: once deployed, every account under a Business Manager
  that has a `production` connection and a reader becomes `never_observed` and raises an
  `attention` signal (and an `info` alert) until it is read once — by design (§4b table row 2).
- The dispatcher process needs the `META_*` reader settings to read anything; production env for
  it is not configured here (`docs/PRODUCTION_ENVIRONMENT.md` not updated by this backend slice).


**S1 dashboard frontend (2026-10-26, mocked-API tests only, not clicked through live):** account
detail has a "Spend" tab (freshness badge, raw latest observation, daily table with "—" for days
without a row, incomplete-day block, baseline, backend disclaimer, latest failed attempt, owner-only
Refresh with 403/409 handling, paginated observation history); Overview has a per-currency spend
card (no cross-currency total, `complete:false` shown). `SPEND_FRESHNESS_META` in
`frontend/src/lib/readiness.ts` has no positive tone.

**S1 Accounts list spend column (2026-10-27, mocked-API tests only):** `GET /ad-accounts` items
carry a compact `spend` object (`freshness`, `observed_currency`, `latest_complete_day`), built for
the whole page in two queries (`spend_service.list_compact_spend`); the Accounts table has a
"Spend" column (freshness badge + raw latest complete-day spend, "—" when Meta returned no row).

## Shipped in A9 — Team Seats, BM/Ad-Account Assignment & Device Session Security

**Step 2 — session architecture (2026-09-09):** dashboard sessions were pure stateless JWT with
no server-side revocation at all until now (see `docs/AUDIT_BEFORE_BUILD_A9.md` for the full
audit). Every login now creates a `DeviceSession` row and embeds its id in the token; every
dashboard request re-checks that row, so a revoked/expired session is refused immediately
rather than trusted until its JWT `exp`. `/api/v1/security/sessions/me`,
`.../{id}/revoke` (refuses revoking your own current session), and
`.../logout-other-devices` (revokes every *other* active session, keeps the caller signed in).
Mirrors A5's existing `ExtensionInstallation` pattern for dashboard sessions specifically —
does not touch or migrate the extension's own, already-working revocation model. Coarse
browser/OS parsed server-side from the user agent, IP kept only as a salted hash, `last_seen_at`
throttled to once per 5 minutes — no fingerprinting, no raw IP, no full user-agent string
stored (A9 guardrails 20-22).

**Step 3 — seat/invitation/assignment schema (2026-09-09):** schema only, no service or route
reads/writes these tables yet (that's Step 4). `WorkspaceSeatPlan` (capacity — never a billing
engine, `seat_used` always computed live from active members, never a cached counter),
`WorkspaceInvitation` (only a token *hash* is ever persisted), `MemberBusinessManagerAssignment`
and `MemberAdAccountAssignment` (both additive, revoke keeps history — no hard delete anywhere).
`WorkspaceMember` gained a `status` column (`invited/active/suspended/deactivated`) that
deliberately excludes `archived` — that state is already `archived_at`, present since A1, and
duplicating it would be two sources of truth for the same fact. Migration `0010_a9_seat_invite_
assign` verified upgrade/downgrade/upgrade clean, including a real fix (a `server_default` the
autogenerated migration was missing, which would have failed against any non-empty
`workspace_members` table).

**Step 4 — core services (2026-09-09):** `SeatPlanService`, `MembershipLifecycleService`
(role change, suspend/unsuspend, deactivate/reactivate, archive — all enforcing "never zero
active owners," suspend and deactivate both immediately revoking every live dashboard session
via Step 2's registry), `AssignmentService` (grant/revoke BM or ad-account scope, duplicate-
active rejected), `ScopeAuthorizationService` (two foundational checks —
`can_view_business_manager`/`can_view_ad_account` — the rest deferred to Step 5 alongside their
actual route wiring), and `InvitationService` including `accept_invitation()` (create/revoke/
resend/accept; only a token *hash* is ever persisted). Resolved with the product owner: an email
that already has a `User` account must accept while authenticated as that exact user (sign in
first); a brand-new email registers as part of accepting. Still no API route or UI for any of
this — that's Step 5/6.

**Step 5 — Team & Seats API (2026-09-09):** 25 endpoints matching the mini-spec's contract
path-for-path — seat plan, members (role/suspend/unsuspend/deactivate/reactivate/archive),
invitations (create/revoke/resend/accept), BM and ad-account assignments, access preview, and the
owner-facing session views. All owner-only except `POST /team/invitations/accept`, which is for
the invitee and signs them straight in on success. Roles are exposed in A9's own vocabulary
(`admin`/`operator`/`viewer`) and mapped to the existing enum at the boundary; `owner` is
rejected by the request schema itself. Suspending or deactivating a member kills their live
dashboard token on the very next request, proven end to end through the real auth stack rather
than asserted.

**Step 6 - frontend (2026-09-09):** `Team & Seats` and `Security & Devices`, both under
Settings rather than the main nav (the mini-spec asks for settings-level modules, not an
enterprise admin console). Seat summary, seat plan, member table with live assignment/session
counts, invite drawer that never offers Owner and says plainly that no email is sent, member
drawer with role change, BM/ad-account scope, effective-access summary and reason-gated
suspend/deactivate/archive, plus a devices page that marks the current session and refuses to
revoke it from there. A deactivated member is never called "deleted" anywhere in the UI.

**First real-browser verification in this project's history.** A6, A7 and A8 each shipped with
an explicit "never clicked through in a real browser" caveat because the browser tooling looked
unavailable; it was a missing system library, fixed the same day.
`backend/scripts/a9_live_verify.py` drives real Chromium against the real stack - **20/20 checks passed**, with
screenshots in `docs/evidence/A9-LIVE/`, covering the unconfigured-capacity state, seat plan
save, the invite flow with its one-time link, last-owner protection, the devices page's own
privacy statement, and no horizontal overflow at 375px/768px.

**Step 7 — scope retrofit (2026-09-09):** until this step every active member of every role
could read every BM and ad account in the workspace (`READ_ROLES = frozenset(WorkspaceRole)`).
Now a non-owner sees only what they are assigned. The check lives in
`AdAccountRegistryService.get()` — the one chokepoint every account-resolving route already
goes through — so readiness, health, events and audit history inherit it rather than each
needing their own check, and a route added later cannot forget it. Alerts are scoped by their
`ad_account_id`; an alert with no account link is not shown to a non-owner, because its scope
cannot be proven. Meta connections and A7/A8 batches are owner-only per the permission matrix.
Out-of-scope is always `404`, never `403`, and the response never names the record. The owner's
own access is unchanged and costs zero extra queries.

**Step 8 — documentation (2026-09-09):** `docs/TEAM_AND_SEATS.md` (seats, roles, member
lifecycle, day-to-day), `docs/SESSION_SECURITY.md` (what is and is not stored about a device,
emergency access removal), `docs/INVITATION_RUNBOOK.md` (invite, resend, revoke, and what to do
when it goes sideways), `docs/ACCESS_SCOPE_MATRIX.md` (the role gate and the resource scope, and
why they are two different things), plus `docs/MINI_SPEC_A9_REPORT.md`.

**Deliberately deferred, not forgotten:** finer-grained "scoped read-only operation history" for
admin/operator/viewer on A7/A8 batches — a batch item stores an external id whose local scope
cannot be proven, so those endpoints are owner-only rather than half-scoped. Reasoning is in the
router itself, `ACCESS_SCOPE_MATRIX.md` and `TEST_LOG.md`.

## A10 (complete) — real Meta provider, read-only

Built, tested offline, and **verified against a live Business Manager on 2026-09-10** with a
system user token: the configured BM reads back, zero writes issued.
`services/meta_graph_transport.py` (the third and only new module allowed an
outbound request — **GET-only by construction**) and `RealMetaBusinessProvider`, whose write
methods **raise** rather than being guarded by a flag. `_provider_for` reaches it only when a
connection is `production` *and* a server token is configured; everything else stays fake.
Decided with the product owner: a long-lived **system user token**, pointed at a **real BM in
read-only mode** rather than a sandbox — which is exactly why the read-only guarantee is
structural. See `docs/AUDIT_BEFORE_BUILD_A10.md` and `docs/RUNBOOK_META_CONNECTION.md`.

**The Meta API has now been called for real — read-only, by hand, on 2026-09-10.** The operator
ran `scripts/a10_live_probe.py` against a live Business Manager with a system user token: the
configured BM reads back, and so do its ad accounts and Pixels. Zero writes were issued, and
none can be. Full results in `TEST_LOG.md`.

**No real Telegram message has ever been sent, and the extension has never been published.**

**A4 Stage B is now half done.** Its two halves need separate approvals, and only the first has
been given. The deployment half is complete: the backend runs on Vibe Host, and on 2026-09-12 the
schema was brought from A5-era to head — migrations 0011-0015 applied under an operator-named
`MIGRATE_ON_START`, confirmed by a `migration complete` log line, after which the variable was
removed. The send half has not started: `TELEGRAM_BOT_TOKEN` is not configured in the deployed
environment, and a real message additionally needs approval for a **named chat** (rule 20), which
deployment approval does not imply (rule 22).

The frontend half of the deployment is still unreachable: its container is healthy and answers 200
internally, while the platform edge returns its catch-all. That is a routing entry, not a code
problem, and needs the hosting panel.

## A10.2 (capability built, never used) — the one real write

Creating an ad account on a live Business Manager is now implemented. **No real create has been
issued**, and building the capability is not permission to use it (rule 22): a first pilot needs
the operator's explicit, separate approval naming the Business Manager.

`MetaGraphTransport` gained exactly one write method, refusing every path except
`{business-id}/adaccount`. It still cannot PATCH or DELETE, so nothing already on Meta can be
changed or removed from here. `test_the_transport_is_get_only_by_construction` was replaced by a
narrower guard, on the record, because its own docstring had named itself the tripwire.

Everything sent is derivable from what the operator previewed and confirmed. A timed-out create is
`unknown` and never `failed` — `failed` invites a retry, and a retry would create a second real
account. `reconcile_create` answers `None` by decision, because Meta has no idempotency key for
creation and name matching is forbidden, so a timed-out create waits for a person to look.

**Still unverified before a first pilot:** billing on `1993884657458857`, and how many of its
ad-account slots remain. A pilot that consumes the last slot is a different decision from one that
consumes the fifth of fifty. A `billing_required` failure code is mapped separately so a billing
problem is named as one.

**Explicitly out of scope, and still refusing:** bulk creation, A7's access-share write, A8's
Pixel-share write, and any automatic retry of an `unknown` item.

## A10.1 (built and click-through verified) — configured BM validation & read-only asset discovery

One configured Business Manager, validated first, then its ad accounts and Pixels read
**read-only** and compared with the A1 registry. `META_BUSINESS_ID` is server configuration and
is never accepted from a request: Meta will not name the business behind a system user token —
verified live, three ways — so the id has to be supplied.

The load-bearing idea is **coverage**. A run may only conclude an asset is absent when every
required edge answered, not merely when nothing errored. That distinction was measured, not
assumed: a real BM's four ad accounts split two and two across `owned_ad_accounts` and
`client_ad_accounts`, so reading only the documented edge would have found two of four while
still reporting a complete scan — and called the other two missing. Edges that were never
attempted are recorded explicitly, per run, alongside `required_edges` so that adding an edge
later invalidates old coverage instead of silently reinterpreting it.

`missing_from_latest_discovery` is the last branch of the decision tree and means only "not
returned by the latest completed discovery" — never deleted, disabled or removed. Nothing in the
registry is ever changed by a discovery.

**Pixel reconciliation is deliberately asymmetric**: Meta → registry works, registry → Meta is
always `out_of_scope`, because `Pixel` has no Business Manager relationship in the A1 schema and
so cannot be proven to belong to the configured BM. No foreign key was added to paper over that.

**A10.3 — authority gate (built 2026-09-11, not click-through verified yet).** Found by running
the multi-BM token experiment against real Meta: a system-user token with **no role** in a
Business Manager still reads that BM's node, and every asset edge answers `200` with an empty
list and no error, while `{bm}/system_users` refuses. Coverage therefore said `complete` for an
inventory of a Business Manager nobody could read — and `complete` is the single gate on
`missing_from_latest_discovery`. Each run now carries a `BusinessAuthority`, asked only of an
empty inventory; without it, coverage degrades to `unknown`. A readable-but-genuinely-empty BM is
untouched, so legitimate absence conclusions still work. See `docs/AUDIT_BEFORE_BUILD_A10_3.md`.

**A10.3 — registry import (built 2026-09-11, not click-through verified yet).** An explicit
per-row "Add to registry" on each discovered ad account that is not registered yet. It closes the
gap that left Business Managers and Accounts showing zero while a discovery listed eight accounts.
It writes through A1's own registry service — same uniqueness guard, same audit row, same
`unknown` readiness — creates the Business Manager row from the reference the run recorded, makes
no provider call, and refuses any id the named run did not return. Deliberately not gated on
coverage or authority: those gate conclusions about absence, and an account that was returned was
observed. Nothing is offered for Pixels, which have no Business Manager relationship to import
into.

**A10.3 — a Business Manager per connection (built 2026-09-12).** Until now every connection read
`META_BUSINESS_ID`, so a connection named after a second business read the configured one and
listed its accounts under the other one's name — observed live with two connections returning the
same eight accounts. `business_manager_reference` is set at creation and never updated (changing it
would reinterpret the runs already recorded against it); empty still inherits the server setting,
and the response says which, because inheriting means the connection is not about a business of its
own. The token axis is untouched and still unanswered — `adsops-admin` has no role in the second BM
— but storing *which* BM to read is common to both possible designs, and a per-BM token could never
live in the database anyway.

**O1.1 — connection discovery workspace (built 2026-09-14).** A page per connection at
`meta-connections/:connectionId` with four tabs: Overview, Ad Accounts, Pixels and Discovery
History. Each asset tab lists every reconciliation row with the Graph edge that returned it, and
filters on that edge and on reconciliation status; the history tab lists every run this connection
recorded, newest first, each with its own coverage, authority and reader identity.

Two things made it possible, both read-only, neither adding a column or a call: `source_edge` on
every reconciliation row (the edge was already stored, but only readable as prose inside `detail`),
and `GET /meta-connections/{id}/discoveries`.

The spec asked for the workspace to be keyed by Business Manager. It is keyed by **connection**
instead, because that is where the data lives: the registry held 0 Business Managers against 7 runs
and 36 observations, so every BM-keyed URL would have 404ed on day one. See
`docs/AUDIT_BEFORE_BUILD_O1_1.md` §1a and `ARCH.md` §4h.

**One reader credential per Business Manager (built 2026-09-14).** A system-user token belongs to
the business that created it. `META_ACCESS_TOKENS_BY_BUSINESS` maps a Business Manager id to its
own credential; anything unmapped keeps using `META_ACCESS_TOKEN` exactly as before, so configuring
nothing changes nothing. Keyed by BM id because the connection already stores that id — **no
migration, no new column, and no credential name in any request body**. Every connection now
reports `reader_source` (`business_specific` / `server_default` / `none` / `fake`), and
`token_configured` is computed per Business Manager instead of being one global boolean that said
"yes" for a business nothing could read. Partner sharing was measured and cannot substitute:
discovery reads the Business Manager node itself, so shared assets surface under the *sharing*
business instead. See `docs/AUDIT_BEFORE_BUILD_MULTI_TOKEN.md` and `ARCH.md` §4i. **Granting access
is still a Business Settings action** — this slice only lets the right credential be used.

**O1.1 follow-up (built 2026-09-14, after the first real use).** Two additions the first
click-through asked for:

- **"Add to registry" now asks once.** The first click offers; a second confirms. The sentence in
  between states both halves: nothing in Meta is created, shared or changed — and a registry record
  cannot be deleted afterwards, only archived (rule 2). One row at a time.
- **The connection Overview says whether that Business Manager is in the registry.** Read from the
  registry, not from Meta. If the lookup fails it says *"Registry could not be checked"* rather than
  "not in the registry" — a failed read is never absence (rule 4).

History deliberately shows no reconciliation: it is recomputed against today's registry, and
pinning it beside a week-old observation would present two moments as one.

**Superseded:** the note below, from A10.1. The import was deferred there because reusing A7's
preview/confirm machinery would have meant a fourth copy of that state machine. It is built here
without that machinery instead — one row, one action, one audit record.

**Deferred on purpose:** internal import/link. The spec asks it to reuse A7's preview/confirm
primitives; `services/meta_batch.py` turns out to hold only a hash and a lease helper, with the
state machine copy-implemented in three services, so building a fourth copy is exactly what the
spec forbids. See `docs/META_READ_ONLY_DISCOVERY.md` and `docs/AUDIT_BEFORE_BUILD_A10_1.md`.

## Shipped in A8 — Bulk Pixel Share (official Meta API only)

A third operation on the exact same engine as A7, adding exactly one new capability
(`share_pixel_access`) and one new batch type — no new mechanism was invented.

- `PixelShareBatch`/`Item`: same draft → preview → confirm → run shape as A7's access-share
  batch, sharing a Pixel (by its external id) onto one or more target ad accounts.
- Reuses A7's `preview_hash` re-check, per-item `idempotency_key`, bounded typed retry
  (`rate_limited`/safely-retryable 5xx only), `unknown`-on-timeout with no blind auto-retry, and
  2-minute queue-crash lease recovery verbatim — `PixelShareBatchService` mirrors
  `AccessShareBatchService` line for line where the two operations are the same.
- `MetaBusinessProvider.share_pixel_access` / `FakeMetaBusinessProvider.share_pixel_access`
  extend the same provider interface A7 defined; the fake provider's idempotency-caching rule
  (cache a terminal outcome only, never a retryable failure) was applied correctly the first
  time here, having been a real bug fixed in A7's create/share paths.
- Capability check gates drafting: a connection whose last check says
  `share_pixel_access: false` gets `409 preview_mismatch`-style refusal at draft time, not a
  false start.
- Frontend: `PixelShareWizard` (5 steps, same shape as `ShareAccessWizard`); `Operations`'s
  "Bulk Pixel share" card is now live (3 of 4 cards live; Team seats/A9 remains a placeholder).

## Shipped in A7 — BM + ad account creation & sharing (official Meta API only)

Two operations, both gated behind an explicit capability check and an explicit operator
confirmation: **create ad accounts** and **share/grant access on an ad account** — nothing else.
No campaign manager, no landing-page/creative work, no automation beyond the confirmed batch
itself.

- `MetaConnection` records what a connection can do (`capabilities_json`, cached
  `business_managers_json`) and whether a credential is configured (`token_configured`,
  computed — never a stored token, same boundary as the Telegram bot token).
- `AccountCreationBatch`/`Item` and `AccessShareBatch`/`Item`: draft → preview → confirm → run.
  `preview_hash` (sha256 over item content) is re-checked at confirm time — an edited batch is
  refused with `preview_mismatch`, never silently run as something different from what was
  shown. Every item carries an `idempotency_key`.
- Bounded, typed retry: only `rate_limited` and a safely-retryable 5xx are retried automatically
  (capped). A timeout becomes `unknown` and is **never** auto-retried — a real API's own
  idempotency contract means retrying a create whose result is ambiguous could double-create an
  account; `unknown` items wait for `reconcile`, or a manual check if reconciliation itself
  cannot resolve it.
- Queue-crash lease recovery: an item stuck `running` past 2 minutes is reclaimed and requeued
  (counted against its retry budget), not stuck forever.
- A successfully created account syncs through the exact same `AdAccountRegistryService.create`
  + `AccountHealthEvaluationService` path every other account uses — it starts
  `readiness=unknown, health=unknown` for the same structural reason any new account does, never
  special-cased as trusted because creation succeeded.
- `FakeMetaBusinessProvider` (mirrors A3's `FakeNotificationTransport` pattern) was the only
  provider wired anywhere **at the time of A7** — capability check, create, share, and
  reconciliation could all be exercised end-to-end with no real Meta App, token, or permission.
  A10 added the real read-only provider alongside it; the fake is still what every environment
  except `production`-with-a-credential uses, so a misconfiguration degrades to "no real call"
  rather than to a surprise one.
- Frontend: `Operations` (4 cards — Create/Share live at the time, Bulk Pixel share/Team seats
  "Coming later" with no execute button; Bulk Pixel share went live in A8, see above),
  `MetaConnections`, `CreateAccountWizard`, `ShareAccessWizard` (5 steps each). Main nav
  simplified to Overview/Business Managers/Accounts/Assets/Operations/Alerts/Settings —
  Readiness/Account Health/Preflight/Audit Log/System Status are hidden, not deleted, still
  fully reachable by URL.

## Shipped in A6 — Preflight Compliance Gate (hidden from nav, not deleted)

Draft-first, rule-based review of a campaign draft before the operator publishes it manually on
Meta. Direction moved on to A7 before this saw production use, so it is deferred rather than
promoted — nothing here was wrong, the operator's priority changed.

- `CampaignDraft`, `PreflightEvaluationRun`, `PreflightFinding`, `LandingPageEvidence` — 20
  typed, versioned rules (copy/language, landing-page, account readiness/health, budget/
  targeting, data quality), a deterministic verdict rollup (never "approved", never "safe" —
  only "no blocking findings under current internal checks").
- `LandingPageCheckService` fetches a landing page through an SSRF-guarded, bounded HTTP client
  (`services/preflight_safe_http.py`): DNS/IP validated before connecting and on every redirect
  hop, hard timeout/redirect-cap/response-size-cap, `html.parser`-only signal extraction, no raw
  HTML ever persisted.
- Acknowledging or resolving a finding never changes `draft_status` by itself — only a fresh
  `evaluate` does, and re-evaluation supersedes the draft's prior findings first so "current
  findings" always means "findings from the latest run".
- Frontend: `Preflight` (list) and `PreflightDetail` (5 tabs: Overview/Findings/Landing Page
  Evidence/Evaluation History/Audit History).

## Shipped in A5 — Chrome context extension

### What it is
A Manifest V3 extension that tells you **which account you are looking at** while you work in
Meta Ads Manager, and shows the readiness, health and open alerts this product already holds for
it. It reads the page and writes events through the API. It changes nothing on any advertising
platform, and it has no capability to.

### Context detection
- The account is identified by **exact account id only**. `act_123456789`, `ACT-123456789` and
  `123456789` are canonicalised to the same value — a format equivalence, stated in the code —
  and then compared for equality.
- **Names are never matched.** They are display-only, and there is no similarity code path for a
  later change to reach.
- Four honest outcomes: `confirmed`, `ambiguous`, `unknown`, `unsupported_page`. Two registry
  rows carrying the same id is `ambiguous`, not a coin flip. An archived account says archived,
  not "not registered".
- The account id is read from the query string; **the query string never leaves the browser**.
  Routes are reduced to an allowlist in the extension and again on the server.

### Popup and side panel
- Popup: account identity, readiness, health, alerts and deep links, or a plain statement that
  the context is not confirmed with a link to pick the account by hand.
- Side panel: the same context plus the **Account Workspace Guard** — a four-item checklist and a
  required reason before a change intent is recorded. It says explicitly that it *records* and
  does not block, because the extension cannot block anything in Ads Manager.
- Quick actions record manual review start/complete, change completed, notes, and policy or
  payment issues. Every one becomes an ordinary A1 account event with an audit row.
- No action anywhere in the extension can pause, publish, duplicate or alter anything on Meta.

### Scope-limited extension session
- The extension exchanges a dashboard login for a **separate, shorter-lived token** and forgets
  the password immediately. The dashboard token is used for one call and never stored.
- That token is **refused by every dashboard route**: it cannot create accounts, change
  readiness, resolve alerts, edit notification policy, trigger a test send, or mint another
  extension session. A token stolen from browser storage is a much smaller problem than a
  dashboard token would be.
- Revocation is a stored fact, not a token expiry: revoking a browser from Settings or from the
  extension stops it on its next request.
- The session lives in `chrome.storage.session`, which is in-memory and cleared when the browser
  closes.

### Event ingestion
- Event types are an **allowlist**, not a free string, so a compromised extension cannot write
  something that reads like a system event.
- The **server** decides severity. A client that could mark its own note "critical" would make
  the timeline worthless.
- Events that record an operator decision require a reason; automatic breadcrumbs do not.
- An event cannot be dated into the future or backdated more than a day.
- Stored context passes an allowlist: page type, context status, sanitised path, client version
  and account id. A raw URL, a query string or a credential cannot land there even if sent.

### Permissions, deliberately narrow
- `storage`, `sidePanel`, `activeTab` — and nothing else. No `cookies`, `webRequest`, `tabs`,
  `scripting`, `debugger`, `proxy` or `<all_urls>`.
- Three host patterns, with `www.facebook.com` scoped to `/adsmanager/*` so the content script
  never loads on the feed, Messenger or a profile.
- The dashboard API is **not** a host permission: requests follow ordinary CORS and the API's
  exact-origin allowlist decides. `extension/PERMISSIONS.md` explains every entry.

### Dashboard side
Settings lists connected browsers with their version and last-seen time, and can revoke any of
them — so a lost laptop can be cut off from another machine.

## Shipped in A4 Stage A — deployment readiness and observability

### Production packaging
- A versioned production Compose overlay supporting two topologies: a managed platform
  (Coolify / Vibe Host) terminating TLS, or a self-managed VPS with an optional `edge` nginx
  profile. The audit could not confirm which target will be used, so neither is assumed.
- Explicit immutable image tags. Compose refuses to start without `IMAGE_TAG`, and `latest` is
  refused by the rollback script.
- **The API image no longer migrates on start.** A schema change is a release step with a
  backup in front of it, not something a crash-looping container replays unattended.
- CPU and memory limits, log rotation, read-only root filesystems, dropped capabilities and
  `no-new-privileges` on every service.
- Database, API and dispatcher have no host port at all; `web` binds to loopback by default.
- Images build with a non-root user and carry no secret in any layer or environment variable.

### Production configuration validation
- Startup validation that **refuses to boot a production process** configured unsafely, and
  warns everywhere else: missing database or auth settings, placeholder or short secrets, a
  wildcard CORS origin, `telegram` transport with no token, a non-HTTPS public URL, published
  API docs, an unstamped release.
- The documented local pilot password is refused in **every** environment.
- Findings name a code and a sentence. They never contain the offending value, and neither does
  any log line or API response.
- Interactive API docs are off in production: the schema is a map of the whole API.

### Backup, restore and rollback
- A backup script that refuses to run below 512 MB free, verifies gzip integrity, and checks
  the dump's **content** — at least 20 `CREATE TABLE` statements and an `alembic_version`
  marker — rather than guessing from its size. It writes a SHA-256 and a JSON metadata file,
  records the run, and renames a failed dump `.suspect` instead of accepting it.
- A restore drill that verifies the checksum, restores into an **isolated** throwaway database,
  checks table count and migration revision, records the result and drops the database again.
  It refuses any name matching the production database.
- An explicit migration release step: back up, record the revision, migrate, verify, and abort
  the release before the version switch if anything fails.
- Application-only rollback to a previous immutable tag. **No automatic schema downgrade and no
  scripted production restore** — both are incident decisions a person makes deliberately.

### Dispatcher scheduling
- A dedicated bounded dispatcher container finally drains the A3 outbox on a schedule: one pass
  at a time, batch 10, a sleep between passes, a stop signal honoured within a second, and
  periodic recovery sweeps.
- Chosen over a systemd timer or cron because neither is available in this workspace or on the
  managed platforms this project deploys to.
- Every pass is recorded, so "the dispatcher stopped" is a visible state rather than silence.
- It runs, records and delivers nothing when the transport is disabled.

### Observability
- A System Status page showing release, database and migration revision, dispatcher state,
  backup age, due and failed deliveries, oldest pending delivery, host CPU/memory/disk with
  warning and critical bands, configuration findings and operational run history.
- **"Never run" stays distinct from "stale"** everywhere: one has never started, the other
  stopped, and collapsing them into a green tick is how an outbox quietly stops delivering.
- Host metrics come from `/proc` and `shutil`, never the Docker socket.
- `worker_status` stopped reporting a constant `not_configured` and is now derived from
  recorded runs.

### Controlled Telegram test send
- A preview endpoint that renders the exact fixed message, the masked recipient and eight
  pre-send checks — and sends nothing.
- Execution behind four independent gates: workspace owner, a server-side switch that is off by
  default, an explicit confirmation, and an approval code proving the preview was seen.
- **The caller supplies no recipient and no message body.** The request schema has no field for
  either, so it is a structural guarantee rather than a check that could be skipped.
- The message carries only an environment label, a timestamp and an optional public link.
- Keyed separately from the alert outbox: a test send creates no alert, writes no delivery row,
  and cannot collide with, suppress or duplicate a real notification.
- Exactly one message per approved preview; a second attempt is refused.

### Runbooks
`docs/RUNBOOK_DEPLOY.md`, `RUNBOOK_ROLLBACK.md`, `RUNBOOK_BACKUP_RESTORE.md`,
`RUNBOOK_TELEGRAM_TEST_SEND.md`, `RUNBOOK_INCIDENT_RESPONSE.md` and
`docs/PRODUCTION_ENVIRONMENT.md` — each with prerequisites, redacted commands, expected output,
verification checkpoints, failure handling and escalation conditions. No real secret appears in
any of them.

## Shipped in A3 — Alert Center and notification delivery

### Alert Center
- Alerts derived deterministically from A2 health signals and failed evaluation runs. A3 reads
  A2; it never recomputes health and never changes a health severity.
- Deterministic `alert_key` per source condition, with at most one active alert per key enforced
  by the database. Re-evaluating an unchanged condition creates nothing.
- Six states: `open`, `acknowledged`, `suppressed`, `resolved`, `expired`, `archived`. Nothing is
  ever deleted; a resolved alert keeps its full history and its delivery record.
- Acknowledge (note required), resolve (reason required), suppress (reason **and** a future
  expiry — indefinite suppression is refused), unsuppress, reopen. None of them touch the A2
  signal, the A1 event, the checklist item or the evidence behind the alert.
- Suppression mutes delivery only: the alert stays visible, and suppressing a critical alert
  warns explicitly and is audited.
- Alerts close automatically when their source condition ends, recorded as closed by the engine
  rather than by a person.

### Notification policy
- One workspace policy: timezone (IANA, validated), quiet hours with cross-midnight support,
  critical bypass, per-severity enablement, reminders, and a chat reference.
- Seeded with safe defaults and **no recipient**, so a new workspace messages nobody.
- Owner-only to change. The Telegram bot token is server-side environment configuration: it is
  not in the database, not in any API response, not in an audit row, and not in a log line.
- The chat reference is masked everywhere it is displayed.

### Delivery (transactional outbox)
- A delivery row is written in the same transaction as the alert that caused it, so the decision
  to notify is as durable as the fact behind it.
- Idempotency key per alert + reason + severity + recipient. Retries append an *attempt*, never a
  second delivery.
- Quiet hours defer a warning to the end of the window in the policy's timezone; they never
  discard it. Critical bypasses by default.
- Every non-send is recorded as a `skipped` delivery with a plain-language reason.
- Bounded dispatcher: `FOR UPDATE SKIP LOCKED` claim, concurrency 1, batch 10, 3 attempts with
  1/5/15-minute backoff, lease-based recovery after a crash.
- Append-only delivery attempts with an allowlisted response code, a safe message id and a
  summarised error — never a raw provider body.
- `python -m app.commands.dispatch_notifications` is the scheduler seam; owner-only
  dispatch and recovery endpoints exist for operators.

### Telegram transport
- Isolated behind one adapter; a structural test asserts it is the only backend module that may
  make an outbound request, and that browser drivers remain banned everywhere.
- Messages are rendered server-side from a fixed allowlist, with control characters stripped,
  newlines collapsed so an operator note cannot forge a field, and safe truncation.
- The dashboard deep link appears only when a public HTTPS URL is configured; a `127.0.0.1` or
  private-range link is omitted rather than sent.
- `FakeNotificationTransport` records what would have been sent. **No real Telegram message has
  ever been sent by this codebase**: the default transport is `disabled` and no bot token exists.

### Surfaces
- Alerts navigation entry and an Alert Center page with URL-synchronised filters, all required
  columns, and severity/status/source/health/readiness/delivery shown as separate values.
- Alert drawer with source rule and version, timeline, notification history with attempts,
  current policy decision, and the four workflow actions. There is deliberately **no "send now"**.
- Overview Alert Center section with the six required cards, each linking to a filtered view.
- Owner-only notification policy in Settings, with capability booleans and a masked recipient.
- Related-alert counts on the account Health tab, linking into the filtered Alert Center.
- A clear banner when Telegram is not configured, which never hides the in-app alerts.

## Shipped in A2 — Account health

### Health signals
- Ten typed, versioned rules in a fixed registry (`a2-v1`). No user-authored rule code, no
  expression parser, nothing evaluated from a string. See [`docs/HEALTH_RULES_V1.md`](docs/HEALTH_RULES_V1.md).
- Every signal carries rule key and version, severity, status, source type and source entity,
  an allowlisted evidence payload, observed and last-evaluated timestamps, and the operator
  guidance for what it means and what to do next.
- Deterministic `signal_key` per rule and source fact; a unique index on `(ad_account_id,
  active_key)` makes a duplicate active signal impossible at the database level.
- Lifecycle: `open` → `acknowledged` → `resolved`, plus `expired` (rule disabled, or account
  archived) and `superseded` (evidence materially changed, so a successor signal was created and
  the previous one kept). Nothing is ever deleted or overwritten in place.
- Signals close automatically when their source fact ends, recorded as resolved by the engine
  rather than by a person. Resolving a signal whose condition still holds legitimately reopens it
  on the next evaluation.

### Health rollup
- Five states: `unknown`, `attention_needed`, `warning`, `critical`, `clear_signals`. No numeric
  score of any kind.
- Acknowledgement is not resolution: an acknowledged signal still counts towards the rollup.
- Freshness is derived on every read, so a `clear_signals` snapshot that has aged past the
  configured interval is presented as `unknown` instead of quietly staying green.
- A failed evaluation records the failure and reports `unknown`; it never leaves a previous clear
  result standing.
- Readiness and health are separate everywhere — database, API and UI. `operationally_ready` does
  not imply `clear_signals`, and `clear_signals` does not imply `operationally_ready`.

### Evaluation
- Triggered synchronously after every relevant A1 mutation (account, checklist, evidence, event,
  manual review, asset link), inside a SAVEPOINT so a health failure can never roll back the
  operator's actual change.
- `HealthEvaluationRun` records every evaluation — trigger, status, engine version, duration,
  result summary, error code and request id.
- Manual per-account recalculation, and an owner-only bounded backfill that requires explicit
  confirmation.
- `python -m app.commands.evaluate_health --batch N` is the scheduler seam for A3.

### Surfaces
- Account Health section on the Overview with the six required cards, each linking to a filtered
  list, plus last-evaluation and freshness caveats.
- Account Health page: URL-synchronised filters, sorting by severity/last evaluated/name, and the
  required columns including readiness, health, freshness and top reason as separate values.
- Health tab on account detail with open, acknowledged and historical signals, the readiness state
  beside it, recent evaluation runs, and manual recalculation.
- Signal drawer with evidence, rule metadata and version, timeline, and the acknowledge/resolve
  flows — each stating plainly that it records an internal outcome, not a platform decision.

## Shipped in A1

### Registry
- Central ad-account registry with workspace scoping, search, filter, sort and server-side
  pagination.
- Ownership mapping to a Business Manager **or** a personal-account reference, or an explicit
  `unknown`.
- Reference records: Business Managers, personal-account references, Pages, Pixels,
  payment-profile references, browser-profile references, proxy references.
- Time-bounded account↔asset links (`linked_at` / `unlinked_at` / `linked_by`). Unlinking closes
  a link and keeps the row, so historical mappings stay answerable.
- At most one active browser-profile reference and one active proxy reference per account;
  re-assigning closes the previous mapping and audits both halves.
- Soft archive and restore for every entity. No hard delete exists anywhere in the API.
- Tags, notes, owner label, country, currency, timezone.

### Readiness
- 14-item default checklist, initialised idempotently when an account is created.
- Deterministic, explainable rollup with four states: `unknown`, `not_ready`,
  `ready_with_warnings`, `operationally_ready`. No numeric score.
- Every result carries item-level reasons, required/completed counts and a data-freshness block.
- Conditional items state *why* they are required (account type, workflow needs a Page/Pixel,
  a landing page is assigned).
- Derived items (`business_manager_confirmed`, `page_linked`, `pixel_linked`,
  `browser_reference_assigned`, `last_manual_review_completed`, …) are computed from recorded
  facts and cannot be hand-marked.
- Evidence records with `provided` / `verified` / `expired` / `rejected` states and expiry;
  item evidence status is derived worst-first from live evidence rows.
- Waivers require a written reason and never satisfy a required item.
- Manual review recording, with an expiry interval (default 30 days).
- Cross-account readiness board grouped by blocking reason. Read-only: no bulk "mark complete".

### Events
- Operator-recorded account events with `info` / `warning` / `critical` severity.
- Unresolved warnings downgrade to `ready_with_warnings`; unresolved critical events force
  `not_ready`.
- Resolution requires a written note.

### Audit and observability
- Append-only audit log for every mutation: actor, action, entity type/id, before/after diff of
  only the changed fields, metadata, request id, timestamp.
- Per-account audit timeline that also covers its checklist items, evidence, events and links.
- Structured JSON logs with recursive redaction and a request/correlation id on every response.
- `GET /health/live`, `GET /health/ready`, `GET /api/v1/system/status`.

### Security
- JWT authentication; workspace scope resolved from the membership, never from the request body.
- Roles (`owner`/`admin`/`buyer`/`viewer`/`auditor`) exist in the data model; only `owner` is
  provisioned in A1, and permission checks are already role-based.
- Requests carrying secret-named fields are **refused** (`forbidden_field`), not silently dropped.
- Values shaped like connection strings or credentials are refused for reference fields.
- Recursive redaction before anything reaches a log line or an audit row.
- CORS allowlist, security headers, no secret in the browser bundle.

### Frontend
- Overview with the six required summary cards, accounts needing review, recently changed
  accounts, checklist-completion distribution, latest audit activity, data-freshness notice.
- Registry table with the required columns, URL-encoded filters, and display-only bulk selection.
- Create/edit drawer grouped into Identity / Ownership / Operational metadata / Assets /
  Browser and proxy references / Notes.
- Account detail with Overview, Assets & References, Readiness, Events and Audit History tabs.
- Ownership references, Assets, Readiness, Audit Log, System Status and Settings pages.
- Empty, loading (skeleton), and error states; errors surface the correlation id.
- `unknown` and `not_ready` are never rendered with success styling — enforced by a single
  colour map and covered by a test.

## Deliberately excluded from A8

| Excluded | Why |
|---|---|
| Any pixel operation beyond sharing access onto ad accounts | Creating, editing or deleting a Pixel is a different, larger surface than access-sharing |
| A new/separate batch engine or retry mechanism | A8's entire justification is reusing A7's engine unchanged; a second engine would be scope creep |
| A real Meta provider | Same open item as A7 — no Meta App/token/approved permission exists yet |
| Blind retry on a timed-out pixel share | Same ambiguous-side-effect reasoning as A7's account creation |

## Deliberately excluded from A7

| Excluded | Why |
|---|---|
| Any operation beyond create-ad-account and share-ad-account-access | Mini-spec scope is exactly these two; a campaign manager or Auto Rules is a materially larger, riskier surface |
| A real Meta provider | No Meta App, token, or approved permission exists yet — wiring one is a separate, later, explicitly-approved change |
| Cookie/session-based automation, browser automation of any kind | Every action goes through the official API only, gated on a capability check the API itself answered |
| Blind retry on a timed-out create/share | Ambiguous side effect — could double-create an account or double-grant access. `unknown` + reconciliation instead |
| Retry on permission/billing/policy/invalid-request failures | Retrying a request the server already durably rejected accomplishes nothing except noise |
| A combined multi-currency spend total anywhere | Still excluded. *Updated 2026-10-26 (S1):* a spend source now exists — `ad_account_spend_observations`, read from Meta — but spend is only ever totalled **per currency** (`GET /spend/summary`), never across currencies, never converted, and a day with no insights row is never a zero |
| Self-granting a role above what the API actually authorizes | The API's own permission model is the only authority on what role is valid |

## Deliberately excluded from A6

| Excluded | Why |
|---|---|
| Creating, editing, publishing, pausing or duplicating a real campaign/ad set/ad | A6 is draft review only — the operator publishes manually, outside this product |
| Any Meta Marketing API write integration | A6 v1 needs no platform credentials at all |
| Image/video creative moderation via a vision API | Text/copy and landing-page checks only, per the mini-spec's stated v1 boundary |
| A generic web crawler or SEO audit tool | Landing-page checks are a fixed, safety-bounded set — reachability, HTTPS, redirects, two content signals |
| Predicting Meta's actual review decision | A6 cannot see or predict a platform's internal decision; verdicts describe internal-rule completeness only |
| Wording like "approved" or "safe to publish" anywhere | Every verdict is worded as an internal-checks statement, never a platform-outcome claim |

## Deliberately excluded from A5

| Excluded | Why |
|---|---|
| Any action that changes something in Ads Manager | The extension has no such capability, and adding one would make it a remote control for advertising assets |
| Reading cookies, `localStorage`, `sessionStorage`, IndexedDB or network traffic | Session material is exactly what this product refuses to touch. A lint rule and a bundle test enforce it |
| Fingerprint collection or spoofing, antidetect behaviour, proxy configuration | Platform-enforcement evasion, forbidden since A1 |
| Auto-login, auto-appeal, checkpoint bypass | Same |
| Fuzzy or name-based account matching | A wrong match on a 30-account workflow is worse than no match. Exact id or nothing |
| A second health, readiness or alert engine | A5 is a viewport onto existing state; a second engine could disagree with the dashboard |
| Writing anything into the Ads Manager page | A detector failure must leave the page exactly as it was |
| `<all_urls>` or a bare `facebook.com` host permission | The content script has no business on the feed |
| Chrome Web Store publishing, or any deployment | Out of scope, and each needs its own approval |

## Deliberately excluded from A4

| Excluded | Why |
|---|---|
| Deploying anything | Stage B. It needs a resolved target and the owner's explicit approval |
| Sending a real Telegram message | Stage B, and a *separate* approval from the deployment one |
| Enabling real dispatch automatically after a deployment | The default outcome of A4 is deployment-ready with delivery opt-in |
| A scripted production restore | A one-command overwrite of a production database is a foot-gun that eventually gets run by accident |
| Automatic schema downgrade on incident | The release being rolled back has already written rows; a downgrade drops the columns holding them |
| Mounting the Docker socket into the API container | It would hand whoever compromises the API full control of the host, for a container restart count |
| A monitoring stack (Prometheus, Grafana, agents) | The target host has no headroom. Lightweight status signals first |
| CI/CD | Out of scope by A4 §3; still a documented follow-up |
| Infrastructure alerts over Telegram | Operational signals are not account health. They stay on the status page unless a MINI-SPEC extends the alert model deliberately |
| Broad auth/RBAC redesign or role UI | Unrelated to deployment |

## Deliberately excluded from A3

| Excluded | Why |
|---|---|
| Telegram bot commands, or any two-way control | A3 is one-way delivery. A command that could pause a campaign would be a remote-control path into advertising assets |
| Auto-remediation from an alert | Every action stays manual and recorded |
| Email, Slack, SMS, webhooks | One channel, done properly, before adding more |
| A "send now" button | It would bypass dedupe and quiet hours, which is how alert fatigue starts |
| A second health engine, or any alert-derived health inference | A2 remains the only source of health computation |
| Celery, Redis, a scheduler, a production cron | Same reason as A2: A1 has none and the VPS has no headroom. A database outbox is smaller and durable |
| Storing a bot token anywhere but server configuration | It is a credential; the database, the API and the logs never see it |
| Real Telegram sends in tests or pilots | Fake transport only; a real send needs a token and the user's explicit approval |
| Deployment, DNS, reverse proxy, Compose runtime | Belongs to a deployment MINI-SPEC |

## Deliberately excluded from A2

| Excluded | Why |
|---|---|
| Numeric ban-risk, safety or trust score | Rejected design: a number hides cause and implies a claim the product must never make |
| ML restriction prediction | No authorised basis for it; it would be a misleading claim |
| Auto-remediation from a signal | A2 mutates no platform asset; every action stays manual and recorded |
| Telegram or any delivery transport | Belongs to MINI-SPEC A3, which reuses these signals |
| Suppression / snooze | A2 §24 allows deferring it; deferred to A3 rather than half-built |
| Rule configuration UI | A1 shipped no settings architecture to extend; rules are read-only and versioned |
| Celery, Redis, periodic scheduler | A1 has none and the target VPS has no headroom; A2 ships a command seam instead |
| Browser/proxy telemetry as a health input | Rejected: environment metadata is not evidence about an account |

## Deliberately excluded from A1

| Excluded | Why |
|---|---|
| Platform API integration / sync | A1 is a registry; an authorised integration belongs to a later phase |
| Campaign publish, pause, edit, duplicate, delete | Out of scope; A1 has no mutation path to any platform |
| Bulk operations | A1 §Non-goals — data and audit foundations first |
| Telegram or any notification delivery | Belongs to MINI-SPEC A3 |
| Browser automation, antidetect, proxy rotation, cookie handling, fingerprinting | Prohibited by the product charter |
| Credential/session storage, payment changes | Prohibited; the API refuses such fields |
| Numeric risk score, restriction prediction | Rejected design — hides uncertainty and implies safety claims |
| Team assignment UX, full RBAC | Data model supports it; UX belongs to MINI-SPEC F1 |

## F1 — Facebook account profiles (2026-10-28)

Answers "which Facebook account do I sign in to, to fix this?" for every ad account. It extends
`PersonalAccountReference` (shown as **Tài khoản Facebook**): holder, two-factor method, where the password
is kept (`vault_reference`), a masked email, recovery note, and links to Business Managers.

- Never stores a password, 2FA seed/code or cookie; the schemas refuse them. The full email is Fernet-encrypted
  and returned only by `POST …/reveal-email` after the viewer's own 6-digit PIN (hashed, 5 wrong tries lock
  15 minutes, every reveal audited without the email). D1 is still **pending** with the owner; this follows the
  proposal (the tool stores where the password is kept, not the password).
- UI: `/facebook-accounts` list, `/facebook-accounts/:id` detail with the PIN dialog, an "Đăng nhập để xử lý"
  panel on the ad-account Overview, a Facebook-account column and filter on Accounts, and a PIN section in Settings.
  Written by hand without `agy` on the user's explicit decision (agy was not authenticated). `none`/`unknown`
  two-factor never use success styling. The "open password vault" link renders only for `https://` values.
- Fixed in review: a buyer could name themself holder (and read the email) and could set the email — both are now
  owner/admin only; PIN attempts are serialised with a row lock; the profile, summary and link/unlink respect
  Business Manager scope; `vault_reference` accepts only `https://` or plain text; the PIN pattern uses `fullmatch`.
- **Follow-ups, not changed:** clearing a PIN is per-User across workspaces (owner decision needed); the archived
  profile filter is inconsistent between routes; an explicit `null` on some fields returns 500; two concurrent
  links to the same Business Manager return 500; the audit spec said `DELETE /team/members/{id}/reveal-pin`, the code
  is `POST /team/members/{id}/reveal-pin/clear`.
- Not verified here: dark mode and 375px in a real browser; migration `0019` on the production database.

## Known limits (follow-ups)

Rewritten 2026-09-14 by checking every claim against the code, and **re-verified the same day**
under rule 41. The list had accumulated since A1 and five of its statements had become false —
including "no real Meta provider exists", written while the product was reading a live Business
Manager. A document that contradicts itself is worse than one that is merely incomplete, so each
line below names how it was verified.

**Two claims here cannot be verified from this workspace and are marked as such rather than left
standing unqualified:** that the extension was never published (no store listing is checkable from
here) and that the *production* schema is still at head (the production database is internal-only;
last confirmed 2026-09-12 from a log line).

### Verification tooling

**Live-verification credentials are decoupled (O2.2, 2026-09-14).** `a6`, `a7_a8`, `a9` and
`o2_1_live_verify.py` all read `ADSOPS_LIVE_EMAIL` / `ADSOPS_LIVE_PASSWORD` through
`backend/scripts/lib/live_auth.py`; a missing variable exits **2** before Chromium starts. No
email or password is committed anywhere in the repository — including in the tests, which match a
prefix rather than storing the value.

This was found because three of those scripts were signing in as an account that **no longer
existed in the development database**, measured the same day. They had been unrunnable for an
unknown length of time and nobody knew, because nobody had run them: a committed credential gives
no signal when it stops being true.

`a10_live_probe.py` is deliberately **not** migrated — it has no dashboard login at all; it makes
one read-only Meta call and asks for the *Meta token* at a hidden prompt. A test states that
decision so a later reader does not "fix" it. Policy and commands:
`docs/LIVE_VERIFICATION_RUNBOOK.md`.

### Still true

- ~~**No CI.**~~ Added 2026-09-14 and **verified green the same day** — run `34819289771` on
  `b2f3fd6`, the workflow's first-ever run: 2 jobs, every step `success`, 341s wall clock, with the
  backend `Tests` step taking 306s (so the suite really ran rather than passing empty).
  `.github/workflows/ci.yml` runs ruff + the backend suite against
  a real Postgres 16 service on 5434 (the address `tests/conftest.py` already defaults to), and
  `tsc -b` + eslint + vitest + build for the frontend, on every push to `main` and every pull
  request. It runs the same commands `CLAUDE.md` gives a person, in the same order, so a green run
  means the same thing in both places. It reaches nothing: the suite forces
  `NOTIFICATION_TRANSPORT=fake` and configures no Meta credential, so the real provider is never
  constructed.
- **No real Telegram message has ever been sent.** `TELEGRAM_BOT_TOKEN` is unset in the deployed
  environment, and the transport is exercised only through `FakeNotificationTransport`. A first
  real send needs the token *and* a separate approval naming a chat (rules 20 and 22).
- **No real ad-account has ever been created.** A10.2 built the capability; rule 22 means building
  it is not permission to use it. Three prerequisites remain: billing on the target Business
  Manager, its remaining account quota, and an approval naming that BM.
- ~~**No scheduled health evaluation.**~~ Built 2026-09-15: `health_sweep_pass()` runs inside the
  existing dispatcher loop and re-evaluates accounts whose evaluation has aged past
  `health_evaluation_stale_after_hours` — the same threshold the read path uses, so the sweep and
  the badge agree by construction. `never_evaluated` and `stale` are counted separately (rule 28),
  and an account nobody has ever assessed is taken first. **Off by default**
  (`HEALTH_SWEEP_EVERY_N_PASSES=0`) — turning it on is a release decision. No migration. Verified
  live the same day: two aged snapshots refreshed, zero Meta calls.
- **Health backfill is synchronous and bounded** — maximum 50 accounts, enforced by
  `BackfillRequest.batch_size` (`ge=1, le=50`), verified 2026-09-14.
- ~~**Rule enable/disable has no UI.**~~ Built 2026-09-15, and the follow-up was wrong about why:
  the schema supported it, **the engine did not**. `enabled_definitions()` discarded a disabled row
  *before* comparing versions, so a workspace override at `v2, enabled=False` was thrown away and
  the global `v1, enabled=True` still won — no workspace had ever been able to switch a check off.
  Measured the same day: all 10 definitions were global, enabled, `v1`. Fixed by choosing the
  highest version per key first and honouring its flag; `PATCH /account-health/rules/{rule_key}` is
  owner-only and writes a **workspace-scoped override**, never editing the shared default.
  Disabling expires the rule's open signals — expired, not resolved — and keeps the history.
- **Evidence has no file storage.** It is metadata plus an optional external link; there is no
  upload layer.
- **Off-host backup transfer is manual.** Nothing ships a backup to an object store, and the
  platform exposes no backup or restore API, so `RUNBOOK_BACKUP_RESTORE.md`'s restore drill cannot
  be executed from this workspace by any route currently available.
- **Resource limits are unproven at runtime.** `docker-compose.yml` declares them; this
  workspace's Docker-in-Docker cgroup is `domain threaded` and cannot apply any, so they are
  validated by `compose config` only.
- **The repo's own compose deploy path is unexercised.** The live deployment is Vibe Host, not
  `docker-compose.production.yml` / `RUNBOOK_DEPLOY.md`.
- **Meta's URL shapes are an assumption.** The extension's route allowlist matches today's Ads
  Manager; when it changes the extension degrades to `unsupported_page` rather than guessing, but
  the allowlist will need updating.
- **A deployment must add `chrome-extension://<id>` to `CORS_ORIGINS`**, and the id is only known
  once the extension is packed. No Chrome Web Store listing, no signing, no update channel.
- **Pixels cannot be imported into the registry.** A `Pixel` has no Business Manager relationship
  in the A1 schema, so there is nothing to import one *into*. Reported in the payload rather than
  hidden: `registry_absence_evaluable` is `false`.
- **Production frontend is unreachable.** Measured 2026-09-14: `audit-ads-app…` and
  `audit-ads-frontend…` both return the platform catch-all while the backend on the same node
  answers `/health/live` 200, and the `audit-ads` stack has been stuck at `status: "deploying"`
  since 2026-09-07. Platform-side. Evidence and the request: `docs/VIBEHOST_SUPPORT_REQUEST.md`.

### No longer true — corrected

- ~~"No real Meta provider exists."~~ `app/services/meta_real_provider.py` has existed since A10
  and has read a live Business Manager: 8 ad accounts (5 owned, 3 client) and 7 Pixels, with
  coverage, reader identity and authority recorded.
- ~~"No real-browser UAT. A person has still never clicked through the app."~~ A6, A7 and A8 were
  click-through verified in 2026-09 with screenshots under `docs/evidence/`, and on 2026-09-14 the
  operator imported two real ad accounts through the UI. That click found a defect 145 automated
  tests had not.
- ~~"No rate limiting."~~ `app/api/rate_limit_middleware.py` exists, with settings and production
  checks behind it. It is per process and in-process by design (rule 37) — do not describe it as
  distributed.
- ~~"The deployment target is unresolved: no git remote, no domain, no confirmed host."~~ The
  remote is GitHub, the host is Vibe Host, and `audit-ads-backend.cmc-1.vibenode.matbao.ai` is
  live with the schema at head. The *backup destination* is still unresolved, which is the part of
  that sentence that was true and is kept above.
- ~~"A second Vibe Host project named `audit-ads` … has been left alone rather than deleted."~~ It
  was deleted. Its service is still in the stack plan, which is why `deploy_stack` must not be run
  without removing it first.
- ~~The duplicated "No real Telegram message" entry.~~ It appeared twice; merged into one.
## Rate limiting

Every request under `/api/v1` is bounded. Two budgets, because two things are being protected:

| Budget | Applies to | Keyed by | Default |
|---|---|---|---|
| Credential exchange | `POST /auth/login`, `POST /extension/connect` | client address | 10 per 5 minutes |
| General API | everything else under `/api/v1` | authenticated subject, else address | 300 per minute |

Health checks are never limited. A refusal is HTTP 429 with the standard error envelope, the
code `rate_limited`, and `Retry-After` in seconds; every response carries `X-RateLimit-Limit`
and `X-RateLimit-Remaining`.

Two honest limits: the buckets live **in the API process**, so running more than one worker
divides the allowance (`RATE_LIMIT_PROCESS_COUNT` states how many, and production warns if it
is above one); and `X-Forwarded-For` is ignored until `RATE_LIMIT_TRUSTED_PROXY_HOPS` says a
proxy is in front, because a client can set that header itself. Both are reported as
configuration findings rather than left for someone to discover.


## Slice F2 — Alerts point straight to the Facebook account to log into (`facebook_identities` + `remediation_checklist`)

- Every alert row in `GET /api/v1/alerts` and every alert detail in `GET /api/v1/alerts/{id}` now includes:
  - `facebook_identities`: the derived operational Facebook profile(s) (`AccountIdentityOut`) for that ad account, resolved via direct `personal_account_reference_id` and active Business Manager links (`personal_account_business_links`), with `label`, `owner_member_name`, `two_factor_method`, `vault_reference`, `email_hint` (masked only), `via`, and `role`.
  - `remediation_checklist`: a deterministic 3-step operational remediation checklist matched by `rule_key` (for all 19 health rules) or `source_type` (`health_evaluation_run`, `discovery_sweep`, `reader_credential`).
- Outbound Telegram messages (`MessageInputs` / `render` in `notification_templates.py` and `NotificationPlannerService` / `NotificationDispatcherService` in `notification_service.py`) now include:
  - `Login to fix: Đăng nhập <label> (người giữ: <holder>, 2FA: <method>, chỗ cất: <vault_reference>)`
  - `Checklist: 1) ... | 2) ... | 3) ...`
  - Never includes full email, `email_hint`, passwords, 2FA seeds/codes, tokens, or safety/approval claims.
- Frontend Alert Center (`/alerts` and `AlertDrawer`):
  - Adds the `Tài khoản FB` (`facebook_identity`) column to `/alerts` with a 1-click link to `/facebook-accounts/{id}` plus holder and 2FA summary.
  - Renders `LoginToFixPanel` (including `vault_reference`) and the ordered `Checklist xử lý sự cố` inside `AlertDrawer`.


## Slice F3 — Tự biết ai có quyền trong BM (`business_users`)
- Quét `GET /{business-id}/business_users` với allowlist `id,name,role` (không bao giờ yêu cầu hoặc lưu `email` từ Meta — Rule 1).
- Đối soát `business_users` với hồ sơ tài khoản Facebook nội bộ (`PersonalAccountReference`) và liên kết BM (`PersonalAccountBusinessLink`).
- Gợi ý khớp tên (`suggested_identity`) để người vận hành xác nhận nối 1 chạm (`POST /api/v1/meta-connections/{id}/discoveries/{run_id}/business-user-links`), tuyệt đối không tự động nối theo tên (Rule 31).
- Tự động mở cảnh báo sớm (`bm_user_access_drift`) và gửi thông báo Telegram khi phát hiện người chưa xác nhận trong BM ("người lạ vào BM") hoặc Admin bị gỡ/hạ quyền ("admin bị gỡ"), kèm hồ sơ FB giữ quyền Admin và danh sách bước xử lý; tự động đóng cảnh báo khi tất cả người dùng đã được xác nhận nối.


## Slice C1 & C2 — Ngân sách cam kết & Cảnh báo tiến độ chi tiêu (`budget_pacing` + `spend_budget_pacing_drift`)
- **C1 — Ngân sách cam kết theo tài khoản quảng cáo (`budget_pacing`)**:
  - Thêm `client_name`, `planned_daily_budget_raw` (ngân sách ngày cam kết) và `planned_monthly_budget_raw` (ngân sách tháng cam kết) vào `ad_accounts` (Migration `0021_c1_client_budget_and_pacing`), từ chối chuỗi âm/0 hoặc chuỗi nghi ngờ bí mật đăng nhập (Rule 1).
  - Tính toán tiến độ chi tiêu (`evaluate_budget_pacing`) theo đúng đơn vị tiền tệ gốc của tài khoản (không quy đổi ngoại tệ, không suy diễn ngày thiếu dòng là `0` — Rule 4):
    - So sánh chi tiêu ngày hoàn chỉnh gần nhất (`latest_complete_day`) với `planned_daily_budget_raw` (`daily_utilization_pct`).
    - Tính tổng lũy kế các ngày đã quan sát trong cùng tháng (`mtd_spend_raw`, `mtd_days_counted`) so với `planned_monthly_budget_raw` (`monthly_utilization_pct`).
    - Phân loại `pacing_status` thành `unconfigured`, `insufficient_data`, `on_track`, `overspending`, `approaching_monthly_budget`, hoặc `underspending` (không dùng nhãn hay màu xanh "an toàn/thành công" — Rule 5 & 6).
  - Trả `budget_pacing` trong `GET /api/v1/ad-accounts/{id}/spend` và `budget_pacing_counts` trong `GET /api/v1/spend/summary`.
  - Hiển thị bảng **Ngân sách cam kết & Tiến độ chi tiêu (C1 & C2)** (`BudgetPacingPanel`) ngay đầu tab Chi tiêu (`SpendTab`) kèm biểu mẫu cập nhật trực tiếp (`PATCH /api/v1/ad-accounts/{id}`).
- **C2 — Cảnh báo tiến độ ngân sách (`spend_budget_pacing_drift`)**:
  - Tự động mở/cập nhật cảnh báo `Alert` (`alert_key = "budget_pacing:{account.id}"`, `rule_key = "spend_budget_pacing_drift"`) khi `pacing_status` rơi vào `overspending`, `approaching_monthly_budget`, hoặc `underspending`.
  - Gắn kèm hồ sơ Facebook đăng nhập (`facebook_identities` — F2) và checklist xử lý 3 bước cả trên Trung tâm Cảnh báo (`/alerts`) lẫn tin nhắn Telegram; tự động đóng (`source_cleared`) ngay khi tiến độ trở về `on_track`, `unconfigured`, hoặc `insufficient_data`.


## Slice F1.5 — Quản lý Thiết bị, Hồ sơ Trình duyệt cố định & Tài khoản Khách gửi (`ownership_type`, `device_label`, `browser_profile_label`, `network_label`)
- Thay thế hoàn toàn bảng Google Sheet quản lý via/nick khách hàng bằng định danh môi trường đăng nhập cố định ngay trên mỗi hồ sơ `PersonalAccountReference` (Migration `0022_f1_5_login_environment`):
  - `ownership_type`: phân biệt rõ `agency_owned` (**Nội bộ Agency**) và `client_provided` (**Khách gửi quản lý**).
  - `client_name`: tên khách hàng / dự án gắn với hồ sơ FB.
  - `device_label`: thiết bị / máy tính / VPS cố định được phép mở nick này (VD: `PC-Ads-02`, `MacBook-Trieu`).
  - `browser_profile_label`: hồ sơ trình duyệt cố định (VD: `AdsPower #108 - Spa Lan`, `Chrome Profile 14`, `GoLogin #22`).
  - `network_label`: nhãn mạng / vị trí IP cố định (VD: `Proxy Tĩnh VN-HCM-03`, `4G Viettel Máy 1` — chặn tuyệt đối chuỗi chứa mật khẩu hoặc URL proxy có thông tin xác thực theo Rule 1).
- Hiển thị trực tiếp môi trường đăng nhập cố định (`Máy`, `Trình duyệt`, `IP/Mạng`, `Nguồn khách hàng`) trên:
  - Danh sách `/facebook-accounts` (kèm bộ lọc theo Nguồn tài khoản & tìm kiếm theo Tên máy / Profile trình duyệt / Khách hàng).
  - Trang chi tiết `/facebook-accounts/{id}`.
  - Khung **Đăng nhập để xử lý (`LoginToFixPanel`)** trên Trung tâm Cảnh báo (`/alerts`), trang Tổng quan tài khoản quảng cáo, và **tin nhắn cảnh báo Telegram**.

### Agency Operations & Anti-Detect Upgrades (F1.5+ / C1+)
- **Environment Collision Guard**: Detects active Facebook identities sharing the same `browser_profile_label` or `network_label` (`shared_browser_profile_with`, `shared_network_with`) and warns operators on `/facebook-accounts`, `/facebook-accounts/:id`, and `LoginToFixPanel`.
- **Cross-Page Operational Visibility**: Renders `budget_pacing_counts` summary strip inside `SpendSummaryCard` on `/`, shows `client_name` + identity environment tags on `/accounts` and `/alerts`, and adds a 1-click Copy Browser Profile button in `LoginToFixPanel`.
- **Fast Account Budget Setup**: Adds `client_name`, `planned_daily_budget_raw`, and `planned_monthly_budget_raw` directly into `AccountFormDrawer`.


## Nolimit-Inspired Agency Operations Upgrades (2026-10-29)
- **Asset Inventory & 7-Day Activity Strip (`/`)**: `GET /api/v1/ad-accounts/readiness/summary` includes `inventory` (`via_counts`, `bm_counts`, `ad_account_counts` with `by_currency`, `unassigned_via_count`, `unassigned_bm_count`, and `activity_7d` with `created_7d`, `blocked_7d`, `recovered_7d`), rendered at the top of `Overview.tsx`.
- **Orphaned Ad Accounts Warning & Filter (`/`, `/accounts`)**: Highlights ad accounts that have no active Facebook identity (VIA) reaching them directly or via BM, with 1-click filtering via `?unassigned_identity=true`.
- **Multi-Horizon Spend Breakdown (`Today partial ? Latest complete day ? Last 7d ? MTD`) & CSV/Excel Reconciliation Export**: `GET /api/v1/spend/summary` and `GET /api/v1/ad-accounts` expose `today_partial_raw`, `last_7d_raw`, and `mtd_raw` per currency (never summing across currencies and never substituting 0 for missing rows), plus a UTF-8 BOM CSV export button on `/accounts`.
- **View Mode Grouping (`All | By BM | By VIA | By Client`) & Payment Profile (`PTTT`) / Currency Badges (`/accounts`)**: Instant grouping switcher on `Accounts.tsx`, plus zero-extra-query `payment_profile_labels` and currency badges on every account row.

## P0 inventory hardening — 2026-11-26 (local only)

The identity/business inventory helper now fails rather than returning empty success on upstream errors and reads cursor pages on the fixed Graph endpoint (maximum 20 pages). No deployment or production parity verified. See docs/P0_EXECUTION_2026-11-26.md.

### P0 follow-up — local changes, 2026-11-26
Legacy pasted-token import is retired with a strict authenticated rejection; its UI input is removed. This eliminates name-based identity merge and automatic archive restoration in that path, rather than authorizing credential intake. Spend summary preserves provider raw strings and reports incomplete coverage again. Not deployed.

- P0 follow-up: full frontend 626 passed / 15 failed / 20 skipped before semantic-token and axe repairs; focused palette/spend/form 19 passed; focused axe 2 passed (35 deselected). Remaining failures are not waived. Full final rerun pending.

## P0 continuation — Telegram and recovery scripts
Local Telegram UI no longer accepts bot token, API rejects supplied credentials and service resolves server configuration only. Backup/restore scripts require verified archive checksum and strict SQL success. Neither change is deployed; real production backup restore and authenticated workflow remain unverified.

P0 continuation (local, 2026-11-26): restored Overview T1 attention/error/readiness/Meta-freshness/discovery permission surfaces using existing components, Accounts T2 default columns and saved-preference fallback, and Alerts delivery/notified visibility. Existing telemetry/navigation retained. Proxy safety note restored. Historical navigation/Settings selectors reconciled with current functionality; final suite result recorded in P0 execution report. Not deployed.

## P2 CSV missing-value hardening — 2026-11-26

Local patch implemented: Accounts CSV distinguishes unknown amounts/currency from observed zero. No new UI, endpoint or schema; see docs/AUDIT_BEFORE_BUILD_P2_CSV.md. Test/release status is recorded separately in TEST_LOG.md; not deployed by this patch session.

## P1-I1 independent email registry — local implementation in progress, 2026-11-26

Independent Gmail personal/Microsoft metadata registry is being implemented from docs/P1_EMAIL_REGISTRY_CONTRACT.md. No provider mailbox/login integration, reminder, asset-link or full-address export. Not deployed or accepted; test and implementation results tracked in docs/P1_I1_EXECUTION_2026-11-26.md. P0/D1 release gates remain in force.

P1-I1 integration update: registry-only eligible-members projection completes owner/admin assignee selection without changing generic team permissions. CORS permits If-Match and exposes ETag. These are local source changes, not deployed; see execution tracker for final verification and remaining staging/release gates.

## Approved follow-up source work — 2026-11-26

CSV now collects all filtered authorized pages with a 10000-row cap and fails closed on detected partial/inconsistent data; textual spreadsheet formulas protected, valid raw numeric precision preserved. Canceled email form/admin responses cannot close newer dialogs; original-scope cache refresh retained. P1-I2 adds default-off registry-only in-app due attention stored in existing AlertPolicy, migration0028; no outbound or provider automation. These source changes are not deployed. See P2_CSV_EXPORT_CONTRACT.md and P1_I2_CONTRACT_ADDENDUM.md; final test evidence in TEST_LOG.md, PG/staging release gates remain.

CI P1 scoped repair (2026-11-28, offline only): Page/retainer callers use POST
archive; domain/audit rows are retained. Six original DELETE guards pass statically.
16 ordinary body opt-outs now use StrictPayload; five additional auth opt-outs
remain blocked by the exact-four policy. This is not a green-CI/release claim.


### CI P1 auth contract hardening — 2026-11-28
Five existing auth protocol bodies are deliberately documented under CLAUDE rule 1
(nine total exceptions), each with extra=forbid. Exact model identities, routes,
methods and complete fieldsets are guarded; ordinary bodies still use StrictPayload.
No auth endpoint, password policy or plaintext persistence contract is widened.
Lifecycle/allowed-field evidence: docs/AUDIT_BEFORE_BUILD_CI_P1_GUARDS.md.
Offline checks do not establish PostgreSQL or deployed behavior.

### Final Page identity / CSV follow-up — 2026-11-28
Separate Page asset sync now matches exact external IDs within the workspace;
name-only drafts stay unlinked. Archived IDs remain tombstones and do not count
as synced/new or receive links/automatic claims. Accounts CSV distinguishes true,
false and missing BM verification, using existing unknown wording. Card fallback
and upstream backend verification defaults remain explicit follow-ups in
`docs/AUDIT_BEFORE_BUILD_FINAL_IDENTITY_CSV.md`. Offline evidence in TEST_LOG.md.

### 2026-11-30 — Local automation isolation hardening

Dispatcher jobs fail independently while retaining cadence and default-off sweeps.
Dispatch/recovery commits each workspace before processing the next; later failures
cannot roll back earlier committed delivery/attempt/audit evidence. Operational
summaries count committed workspaces and include workspace_failures/delivery_errors;
partial/all-failed runs are explicit. Production compose now forwards existing
health/spend/discovery cadences, batches and Meta reader settings with off/empty
defaults. Source only, not deployed. No exactly-once delivery guarantee: provider
acceptance followed by DB failure remains ambiguous. See
[mini-spec](docs/AUDIT_BEFORE_BUILD_AUTOMATION_ISOLATION.md) and TEST_LOG.md.

## READ_RESILIENCE — source-only, 2026-11-30

GET requests now have a 30s default deadline covering headers and JSON body; explicit timeouts override it. Overview and shared spend summary consumers pass TanStack cancellation. Mutations gain no deadline/retry. Early-risk selects one latest successful unarchived observation per requested account in SQL rather than materializing its full history. Offline checks only; no deployed availability/performance claim. See docs/AUDIT_BEFORE_BUILD_READ_RESILIENCE.md.

## Readiness consistency repair — 2026-11-30 (local only)

Summary and board now evaluate current recorded facts rather than persisted readiness.
Board filters computed status before its page limit, ordered by UUID. Detail read-only
evaluation shares the evidence projection and never flushes checklist changes. Existing
readiness rules, inventory fields and permission scopes are retained. Offline checks: see
TEST_LOG.md; no deployment or live validation.

### FP-UI — existing Fanpage presentation (2026-11-30, local source only)
Removed Trust-percent, invented missing values and safety/checkpoint assurances in
FanpageControlCenter. Internal metrics disclose inferred inputs; stored LIVE does not
establish ad eligibility. Proposed bilingual wording is marked awaiting approval.
Group management/join is not implemented in audited dashboard/API/extension routes;
legacy desktop browse_groups only navigates to the Group feed. No menu added.
See docs/AUDIT_BEFORE_BUILD_FANPAGE_TRUTHFUL_UI.md for limits and residuals.

2026-12-02 — Desktop P0 source now distinguishes verified sessions from stored JWTs; Windows acceptance remains pending. See [P0 report](docs/DESKTOP_P0_AUTH_REPAIR.md).
