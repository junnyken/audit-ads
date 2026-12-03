# ARCH

Architecture of the AdsOps Control Center as of MINI-SPEC A5.

## 1. Shape of the system

```
Browser (React 18 + TypeScript + Tailwind + TanStack Query)
  │  REST, bearer JWT, JSON
  ▼
nginx  ── serves the SPA, proxies /api and /health to the API container
  │
  ▼
FastAPI
  ├─ middleware: request/correlation id → structured JSON log → security headers → CORS
  ├─ deps: ApiContext (session, user, membership, workspace, audit writer)
  ├─ routers: auth · ad-accounts · references · readiness · events · audit · system
  │           · account-health · alerts · notification policy · notifications
  ├─ services: registry · references · links · checklist · evidence · rollup · events
  │            · audit · workspace access · redaction
  │            · health rules · health engine · health signals · snapshots · runs · backfill
  │            · alert derivation · alert lifecycle · notification planner · outbox dispatcher
  │            · quiet hours · message template · transport adapter (Telegram / fake)
  └─ SQLAlchemy 2.0 (sync) → PostgreSQL 16
```

A4 adds one long-running process — the dispatcher — and still no broker: the notification outbox is database-backed and
its dispatcher is a bounded, short-lived batch invoked by a command or an owner-only endpoint.
There is still no Redis and no worker after A2. Health evaluation is the second background-shaped
job, and it is handled the same way readiness is — synchronously, inside the transaction of the
mutation that caused it, wrapped in a SAVEPOINT. A1's only background-shaped work is readiness
recalculation,
which is a handful of indexed reads; running it inside the mutation's transaction is both
cheaper and more honest than a queue, because a stored readiness state can never be newer than
the data it was computed from. The target VPS (4 vCPU / 8 GB, already loaded) has no budget for
a broker that buys nothing.

## 2. Request lifecycle

0. `RateLimitMiddleware` consumes a token from the caller's bucket and short-circuits with
   429 before any routing, session or database work. It is registered first and therefore runs
   innermost, so its refusal still passes back out through the CORS, security-header and
   request-context layers — a 429 that lost its CORS headers would reach a browser as an
   opaque failure instead of a stated reason.
1. `RequestContextMiddleware` assigns or accepts `X-Request-ID`, stores it in a `ContextVar`,
   echoes it on the response, and logs one structured line (method, path, status, duration —
   never query values or bodies).
2. `get_context` decodes the JWT, loads the user, the workspace and the membership. **The
   workspace id comes from the membership, never from the request.** That is what makes
   cross-workspace access structurally impossible rather than a rule each endpoint has to
   remember.
3. `get_write_context` additionally requires a mutating role.
4. The router calls services, which share one `Session`. The route commits once.
5. Every mutation writes its audit row in that same transaction, so a commit persists both the
   change and its record, or neither.
6. Errors become `{"error": {code, message, details, request_id}}`.

## 3. Data model

14 domain entities plus `users`:

```
Workspace 1─* WorkspaceMember *─1 User
Workspace 1─* BusinessManager · PersonalAccountReference · AdAccount · Page · Pixel
             · PaymentProfileReference · BrowserProfileReference · ProxyReference · AuditLog

BusinessManager           1─* AdAccount
PersonalAccountReference  1─* AdAccount
AdAccount *─* Page | Pixel | PaymentProfileReference | BrowserProfileReference | ProxyReference
          via AccountAssetLink (linked_at / unlinked_at / linked_by / unlinked_by)
AdAccount 1─* ReadinessChecklistItem 1─* ReadinessEvidence
AdAccount 1─* AccountEvent
```

Conventions:

- Every workspace-scoped table carries `workspace_id`, so authorization is a database predicate.
- Every domain table has `created_at`, `updated_at`, `archived_at`. Nothing is hard-deleted.
- `audit_logs` is the single exception: append-only, no `archived_at`, no update or delete path.
  An immutable record that can be archived is not immutable.
- Enums are `native_enum=False`, which compiles to a plain `VARCHAR(48)` **with no CHECK
  constraint** under SQLAlchemy 2.0.36 (corrected 2026-10-26: this line used to say "VARCHAR +
  CHECK"; `docs/AUDIT_BEFORE_BUILD_SPEND.md` §2b compiled the DDL and found none, and no migration
  declares `create_constraint`). A new value therefore needs no migration — S1 relies on this — and
  the allowlist lives in the Python enum, enforced on write by `validate_strings=True`.
- `sa.Uuid` and `sa.JSON` keep the schema portable, so the same migration is verifiable
  anywhere.

Constraints and indexes:

- `unique(workspace_id, external_account_id)` on `ad_accounts`; blank external ids normalise to
  `NULL` so several accounts may legitimately have none.
- `unique(ad_account_id, item_key)` on checklist items (this is what makes initialisation
  idempotent at the database level, not only in code).
- Uniqueness per workspace on every reference's external identifier.
- Composite indexes for the list filters (`workspace_id` with `archived_at`, `status`,
  `readiness_status`, `updated_at`, `last_manual_review_at`) and for audit retrieval
  (`workspace_id + created_at`, `entity_type + entity_id`).

## 4. Readiness engine

`app/services/readiness.py` is a pure function: account + checklist items + events + link facts
→ a result. It touches no database, which is why its 25 unit tests describe rules rather than
fixtures. `ReadinessRollupService` loads the facts, calls it, and persists the outcome.

### Item kinds

- **Operator items** need an explicit review, and where `requires_evidence` is set, verified
  evidence too.
- **Derived items** are computed from facts already recorded — an active link, an ownership
  mapping, a review timestamp. They cannot be hand-marked; the API refuses it with a 409. This
  is what stops "browser reference assigned" being ticked while none is assigned.

### Per-item outcome

| Condition | State |
|---|---|
| review `needs_update`, evidence `rejected`/`expired`, item past `expires_at`, or a waiver on a required item | `problem` |
| review `completed` and (no evidence required or evidence `verified`) | `satisfied` |
| review `completed` but evidence not verified, review `in_review`, or `not_reviewed` | `unknown` |
| condition not met for this account | `not_required` |

A waiver is recorded with its reason and still does not satisfy a required item (A1 §B).

### Rollup precedence (algorithm v1)

1. Archived account → `unknown`, reason `account_archived`.
2. Status `restricted` or `disabled` → contributes a critical reason.
3. Unresolved `critical` events → critical reasons.
4. Any required item in `problem` → warning reasons.
5. **If 2, 3 or 4 produced anything → `not_ready`.**
6. Any required item in `unknown` → `unknown`.
7. Account status still `unknown` → `unknown` (materially incomplete).
8. Unresolved `warning` events → `ready_with_warnings`.
9. Otherwise → `operationally_ready`.

Known-bad outranks unknown, and unknown outranks ready. `operationally_ready` therefore requires
every required item satisfied, a current manual review, no unresolved warning or critical event,
and a status that is not restricted or disabled.

### Conditional requirements

| Item | Required when |
|---|---|
| `business_manager_confirmed` | `account_type == business_manager` |
| `personal_account_reference_confirmed` | `account_type == personal_reference` |
| `page_linked` / `pixel_linked` | the operator marked the account as needing a Page / Pixel |
| `landing_page_verified`, `contact_policy_verified` | a landing page URL is assigned |
| `proxy_reference_reviewed` | never required — advisory only, surfaced as an `info` reason |

The condition is an explicit operator-set flag rather than an inference from unrelated metadata
(A1 Guardrail 6), and the engine returns the reason with every item.

### Data freshness

`last_synced_at` is `null` in A1 because nothing syncs, so freshness reports `unknown`. It is not
reported as `current`.

## 4b. Health engine (A2)

Health answers a different question from readiness and therefore has its own engine, its own
vocabulary and its own tables. Readiness asks *are the operational prerequisites documented and
current?*; health asks *what needs attention now, and why?* Neither implies the other, and both
are displayed side by side.

```
A1 facts ──► HealthFacts ──► typed rule registry ──► SignalCandidate[]
(account status,               (10 rules, versioned,      (deterministic signal_key
 readiness result,              pure functions)            + allowlisted evidence)
 checklist + evidence,                                             │
 unresolved events)                                                ▼
                                                    AccountHealthSignal reconcile
                                                    (open / acknowledge / resolve /
                                                     expire / supersede — never delete)
                                                                   │
                                                                   ▼
                                                     roll_up() ──► AccountHealthSnapshot
                                                                   + HealthEvaluationRun
```

### Rules

`app/services/health_rules.py` holds a fixed registry of typed rules. A rule is a Python function
with metadata, not a stored expression: A2 forbids user-authored rule code, and a registry keeps
evaluation deterministic, reviewable and cheap. `health_rule_definitions` rows mirror the registry
so rules can be enabled, disabled and versioned; they are seeded lazily and idempotently on first
use, so one definition of the rule set cannot drift from a second copy written in SQL.

A disabled rule stops producing candidates. It never erases what it produced before: existing
active signals from that rule are marked `expired`, and the history stays.

### Signal lifecycle and deduplication

`signal_key` is `rule_key` plus a source scope (`account`, `readiness`, `checklist`,
`manual_review`, `inputs`, `event:<uuid>`). On each evaluation:

| Situation | Outcome |
|---|---|
| Candidate with no active signal | New signal, `open` |
| Candidate matching an active signal, same evidence hash | Only `last_evaluated_at` is touched — which is what preserves an `acknowledged` status instead of resetting it |
| Candidate matching an active signal, different evidence hash | Successor signal created; the previous one becomes `superseded` and points at its replacement |
| Active signal with no matching candidate | `resolved` by the engine (`resolved_by` is NULL), or `expired` if its rule was disabled |

Uniqueness is enforced by the database, not by hope: `active_key` mirrors `signal_key` while a
signal is open or acknowledged and is NULL otherwise, with `unique(ad_account_id, active_key)`.
A PostgreSQL partial index would also work but would break A1's property that one migration runs
on any backend; NULLs never collide in a unique index on either.

The evidence hash excludes volatile keys (`recorded_at`), so editing an unrelated field on an
account does not supersede a signal that still says the same thing.

### Rollup, algorithm version 1

1. Archived account → `unknown`, freshness `not_applicable`, active signals expired.
2. Failed evaluation → `unknown` with `health_evaluation_failed`.
3. Any active `critical` → `critical`.
4. Else any active `warning` → `warning`.
5. Else any active `attention` → `attention_needed`.
6. Else any active `unknown`-severity signal → `unknown` (the engine could not assess).
7. Else, if the evaluation is current → `clear_signals`.
8. Else → `unknown` with `health_evaluation_stale`.

Acknowledged signals count in steps 3-6. Acknowledging records that you saw something; it is not
a claim that it is fixed.

### Freshness is derived at read time

A snapshot records what was true when it was written, and without a scheduler nothing rewrites it
as it ages. `present_snapshot()` therefore recomputes freshness on every read and downgrades a
stale `clear_signals` to `unknown`. The list endpoint expresses the same rule in SQL so filters
and counts agree with the rows behind them. This is the difference between "we checked and found
nothing" and "we have not checked lately", and the second must stay visible.

### Failure isolation

`evaluate_account_safe()` runs the evaluation inside `SAVEPOINT`. If a rule raises, only the
health work rolls back: the A1 mutation still commits, a `failed` HealthEvaluationRun is written
with the exception type, and the account's snapshot is set to `unknown`. This is what makes
synchronous evaluation safe to hang off every mutation.

### Evaluation triggers

Account create/update/archive/restore, asset link/unlink, checklist review, evidence
add/update/archive, manual review, account event create/update/resolve, manual recalculation and
backfill. Each records its `trigger_type` on the run.

### Cost

Measured on 30 accounts (see `TEST_LOG.md`): ~44 ms and 31 queries per account, no measurable RSS
growth. No browser, no external call, no new runtime dependency.

## 4c. Alert Center and notification outbox (A3)

A third concept, kept as separate from health as health is from readiness:

| Concept | Owner | Question it answers |
|---|---|---|
| Readiness | A1 | Are the required operational records complete and current? |
| Health | A2 | What needs attention on this account, and why? |
| **Alert** | **A3** | **What is waiting for the operator, in what workflow state?** |
| **Notification** | **A3** | **What was actually sent, when, and what happened to it?** |

```
A2 evaluation (inside its own SAVEPOINT)
  └─ signals reconciled, snapshot written, run finished
       └─ A3 derivation (nested SAVEPOINT of its own)
            ├─ alerts reconciled against current A2 facts
            └─ NotificationDelivery rows written in the same transaction   ← the outbox
                                    │
Dispatcher (command, or owner-only endpoint)
  └─ claim due rows: SELECT … FOR UPDATE SKIP LOCKED, batch 10, concurrency 1
       └─ render server-side from an allowlist
            └─ TelegramTransport | FakeNotificationTransport
                 └─ append NotificationDeliveryAttempt, update delivery status
```

### Why an outbox rather than a queue

A2 deliberately shipped no broker. Adding Redis and Celery for notification delivery would add a
container, a process and a failure mode to a VPS that has room for none of them. A database
outbox gives the same guarantees that matter here — durability, idempotency, retry history and
restart recovery — using tables that are already backed up with everything else. A later infra
phase can move the dispatcher behind Celery without changing a single alert or delivery contract.

### Why derivation is nested inside the health savepoint

A2 wraps evaluation in a SAVEPOINT so a health failure cannot roll back the operator's mutation.
A3 opens a **second, nested** savepoint around alert derivation, so an alerting bug degrades
alerting and nothing else: the A1 change commits, the health snapshot stands, and the evaluation
run records `alert_derivation_error`. A test proves exactly that.

The evaluation run is also marked finished *before* derivation runs. Derivation asks "what is the
latest word on this account?", and a run still marked `running` would leave a previous failure
looking current — a recovered account would then never clear its failure alert.

### Deduplication and uniqueness

Two keys, both persisted, neither in memory:

- `alerts.alert_key` identifies a source condition; `active_key` mirrors it while the alert is
  open, acknowledged or suppressed, with `unique(workspace_id, active_key)`.
- `notification_deliveries.idempotency_key` is `alert + reason + severity + recipient`, unique per
  workspace. Planning upserts against it, so re-evaluation cannot produce a second message.

Retries never create a delivery row — they append an attempt.

### Quiet hours

Evaluated with `zoneinfo` in the policy's timezone, never the server's, with cross-midnight
windows handled directly. A warning raised inside the window is **scheduled** for the end of it,
not dropped. Critical bypasses when the policy says so. An unresolvable timezone produces a
`skipped` delivery with `timezone_not_configured` — A3 never guesses an hour to message someone.

### The transport boundary

One interface, two implementations, and a structural test that keeps it that way:
`services/telegram_transport.py` is the only backend module permitted to import an HTTP client,
and browser drivers stay banned everywhere. The token is read from server configuration, is
interpolated into the request URL (which is therefore never logged), and appears in no database
column, no API response, no audit row and no attempt record. `FakeNotificationTransport` records
what would have been sent, which is what every test and the live pilot use.

### What A3 cannot do

There is no path from an alert to an advertising platform. Telegram is one-way: no bot commands,
no callbacks that change state, no recipient chosen per alert, no message body accepted from a
caller. The dispatch endpoint takes a batch size and nothing else.

## 4d. Deployment topology and operational observability (A4)

```
Internet ──HTTPS 443──► platform proxy (Coolify / Vibe Host)   ── or ──►  edge  (nginx, TLS)
                                        │                                   │  [profile: edge]
                                        └───────────────┬───────────────────┘
                                                        ▼
                                            web   (nginx, static React build)
                                                        │ /api, /health
                                                        ▼
                                            api   (FastAPI, uvicorn, 1 worker)
                                                        │
                              dispatcher ───────────────┼──────────────►  db  (PostgreSQL 16)
                              (bounded loop)            │                  private network only
                                                        ▼
                                                persistent volume
```

Two supported shapes, chosen at deploy time rather than assumed: a managed platform terminates
TLS, or the optional `edge` profile does it for a self-managed VPS. The audit could not confirm
which target will be used, and artifacts that only work on one would have been guesswork.

### Why the API image stopped migrating on start

A1–A3 ran `alembic upgrade head` in the container command. That is convenient and wrong: a
crash-looping container replays migrations with nobody watching, and there is no backup in
front of it. A4 makes the migration an explicit release step
(`scripts/release_migrate.sh`) that backs up first, records the revision, and **aborts the
release before the version switch** if anything fails.

### Why the dispatcher is a container, not a timer

A3 left the outbox durable but undrained. A4 §E offers a systemd timer, a cron entry or a
dedicated process. The audit found systemd not running in this workspace and no crontab, and
neither Coolify nor Vibe Host gives host-unit access — so a container is the only mechanism
that works on every target this project can actually deploy to. It is bounded by construction:
one pass at a time, batch 10, a sleep between passes, and a stop signal honoured within a
second.

### Operational runs

One additive table, `operational_runs`, records dispatch passes, recovery sweeps, backups,
restore drills, migration releases and test sends. It is deliberately **not** workspace-scoped:
a dispatch pass covers every workspace and a backup covers the whole database, so pretending
either belongs to one tenant would make the "stale dispatcher" signal wrong the moment a second
workspace exists.

Its `summary_json` passes through an allowlist. A path, a connection string, a recipient or a
provider body is dropped rather than trusted, because this table is what the status page reads.

**"Never run" is a distinct state from "stale"** throughout: one has never started, the other
stopped. Collapsing them into a healthy/unhealthy flag is precisely how an outbox stops
delivering without anyone noticing.

### Host metrics without the Docker socket

CPU, memory and disk come from `/proc` and `shutil.disk_usage` inside the API container.
Mounting the Docker socket would give whoever compromises the API full control of the host — a
far larger risk than the container restart counts it would buy. Container-level detail therefore
comes from the host or the platform, not from the application.

### The controlled test send

A delivery verification, not a product notification. It creates no Alert and writes no
`NotificationDelivery`: it sends through the transport directly and records an
`OperationalRun`. That keeps its dedupe key entirely outside the alert outbox, so a test message
can never collide with, suppress or duplicate a real one.

Four independent gates: workspace owner, a server-side switch that is off by default, an
explicit confirmation, and an approval code proving the exact destination and message were
previewed. The request schema carries **no recipient and no message body** — a structural
guarantee rather than a check that could be skipped.

## 4e. Chrome context extension (A5)

```
 Meta Ads Manager tab
   │  content script  (isolated world, read-only)
   │    reads: the `act` id in the URL, the route path, the tab title
   │    writes: nothing to the page, ever
   ▼
 service worker  ── the only holder of the session, the only network caller
   │                POST /api/v1/extension/context/resolve
   │                POST /api/v1/extension/events
   ▼
 AdsOps API
   ├─ ExtensionContextResolver  → exact id match, or an honest "I don't know"
   ├─ ExtensionSummaryService   → composes A1 readiness + A2 health + A3 alerts
   └─ ExtensionEventIngestService → A1 AccountEventService (audit row, readiness recalc)

 popup / side panel / options  — extension pages, no network access of their own
```

### Two tokens, not one

The extension exchanges a dashboard login for a **separate** token carrying `token_use:
"extension"` and an `installation_id`. Three dependencies keep them apart:

| Dependency | Accepts | Used by |
|---|---|---|
| `Ctx` | dashboard only | every existing route |
| `ExtCtx` | extension only, and only while the installation is live | the extension routes |
| `AnyCtx` | either | the one read-only account summary |

A token lives in browser storage, which is a weaker place than a dashboard tab. So the one that
lives there cannot create an account, change readiness, resolve an alert, edit notification
policy, trigger a test send, or mint another session. That is the whole point of issuing a
second token instead of reusing the first.

Revocation is a **row**, re-checked on every request, so cutting off a browser takes effect
immediately rather than whenever its token would have expired.

Tokens minted before A5 carry no `token_use` claim and are treated as dashboard sessions, so
adding the claim signed nobody out.

### Exact matching, and why canonicalisation is not fuzzy matching

Ads Manager writes the account as `act=123456789` in a query string; the registry may hold
`act_123456789`. A5 canonicalises both — trim, lowercase, drop an `act_` prefix — and then
requires **equality** against a small closed candidate set resolved in SQL. It is a *format*
equivalence, and it never makes two different ids equal.

Names are display-only. There is no similarity function anywhere in A5, so a future change
cannot accidentally reach one, and a test asserts that an account with an identical name but a
different id is not matched.

### Nothing leaves the browser that we would not want stored

The account id is extracted from the query string; the query string itself is discarded before
the request is built. Routes are reduced to an allowlist in the extension **and again on the
server** — the browser side is a convenience, the server side is the guarantee. What is stored
on an event passes a third allowlist: page type, context status, sanitised path, client version,
account id.

### Why the extension is its own package

MV3 needs three HTML entry points, an ES-module service worker and an IIFE content script — an
isolated-world script has no module loader, so a split bundle would fail silently on the page.
The extension therefore has its own build, and a test asserts the shipped content script
contains no `import`.

### What the extension cannot do

There is no code path from the extension to any advertising platform, and none to the operator's
session material: no `cookies`, `webRequest`, `tabs`, `scripting`, `debugger` or `proxy`
permission, no `<all_urls>`, and lint rules that make `document.cookie`, `localStorage`,
`sessionStorage` and `indexedDB` errors rather than choices. The Account Workspace Guard records
that a person checked; it does not block, and the UI says so — claiming otherwise would be a
safety promise the product cannot keep.

## 4f. Meta provider and read-only discovery (A7 / A10 / A10.1)

```
route ──> _provider_for(connection) ──> FakeMetaBusinessProvider      (default)
                                   └──> RealMetaBusinessProvider      (production + token)
                                              │
                                              └──> MetaGraphTransport  (GET-only)
```

`_provider_for` returns the real provider only when a connection is marked `production` **and**
`META_ACCESS_TOKEN` is configured — two deliberate acts by different people, one recorded in the
database and one in the deployment. Either alone stays fake, so a misconfigured environment
degrades to "no real call" rather than to a surprise one.

**The no-write boundary is structural, not a setting.** The real provider's `create_ad_account`,
`share_ad_account_access` and `share_pixel_access` raise `MetaWriteNotEnabled`, and
`MetaGraphTransport` exposes no method that can issue anything but a GET. Two independent
reasons, neither of which can be flipped by configuration.

### One reader, so answers cannot disagree

Every Business Manager read goes through `RealMetaBusinessProvider._read_business_managers()`.
This was learned the hard way: after the first fix there were still **three** readers, and the
one left outside the helper was `probe()` — the operator's own live verification tool. With
`META_BUSINESS_ID` configured it reported zero Business Managers while the capability check
could see one. A verification tool that contradicts the product is worse than either answer
alone, so a test now exercises each public reader in isolation and fails if any of them reaches
for `me/businesses` while an id is configured.

`META_BUSINESS_ID` exists because Meta will not name the business behind a system user token —
established live by asking three ways, not assumed. It is configuration, never a request field;
it is not a secret, so unlike the token it may appear in logs and responses.

### Discovery and reconciliation (A10.1)

```
validate configured BM ──> read assets per edge ──> persist observations
                                                         │
                          registry ────────────────> reconcile at read time
```

Validation is a gate: assets are read only after the configured BM was actually read back,
because an inventory from a BM nobody could confirm cannot be attributed to anything.

Three tables — `business_manager_discovery_runs`,
`discovered_ad_account_observations`, `discovered_pixel_observations`. Reconciliation has **no**
table: the spec calls it rebuildable from observations plus registry state, and something
rebuildable is one less copy that can drift against the two sources it summarises.

Every run records the identity it read as (`provider_actor_*`, surfaced as `read_as`). Measured
2026-09-11: the same Business Manager returned 4 ad accounts to an *Employee* system user and 8
to an *Admin* one. An inventory is a fact about the reader as much as about the BM, and a run by
a narrower token would otherwise report `complete` truthfully while licensing
`missing_from_latest_discovery` for records a broader token had just confirmed. Identity is
established *before* the inventory it qualifies; a test pins that ordering rather than merely
asserting both calls happened.

Coverage is the load-bearing concept. `complete` is derived from whether every `required_edge`
answered — never from the absence of errors, because an edge nobody asked for raises no error,
and that is the case that produces a confidently wrong "missing". The per-edge record includes
edges that were never attempted, and `required_edges` is stored per run so adding an edge later
invalidates old coverage instead of silently reinterpreting it.

Coverage alone still had a hole, found on 2026-09-11 and closed by A10.3. A token with **no role**
in a Business Manager reads that BM's node normally and gets `200` with an empty list and no error
from every asset edge, while `{bm}/system_users` refuses outright. Every required edge answers, so
coverage says `complete` — on an inventory of a Business Manager nobody could read. Each run now
carries a `BusinessAuthority`, asked only when the inventory came back empty: a non-empty result
proves its own authority, an empty one must establish it or its coverage degrades to `unknown`.
The gate is authority, not emptiness — a readable BM that genuinely holds nothing still reports
`complete`, because gating on emptiness would suppress every legitimate absence conclusion for a
BM that was emptied deliberately.

A10.3 also moved the Business Manager from server configuration onto the connection. Until then
every connection read `META_BUSINESS_ID`, so a connection named after a second business read the
configured one and listed its accounts under the other one's name — observed live with two
connections returning the same eight accounts. The reference is set at creation and never updated;
changing it would silently reinterpret the runs already recorded against it. Empty still inherits
the server setting, and the response says which, because inheriting means the connection is not
about a business of its own. The **token** axis is untouched: whether one system-user token can
read a second Business Manager's assets is still unanswered, and a per-BM token could not live in
the database regardless (rule 1) — storing which BM to read is common to both possible designs,
which is why it could be built before that question was settled.

`missing_from_latest_discovery` sits last in the decision tree, behind `unknown`, `matched` and
two `out_of_scope` branches. Pixels can never reach it: `Pixel` has no Business Manager
relationship in the A1 schema, so a registry Pixel cannot be shown to belong to the configured
BM. That asymmetry is reported in the payload rather than hidden.

### 4g. The one write (A10.2)

A10 made "read-only" a property of the types, with two independent barriers: the provider's write
methods raised, and the transport had no method that could POST. A10.2 removed the second one —
deliberately, visibly, and as narrowly as it could be removed.

`MetaGraphTransport.post()` exists and refuses every path except `{business-id}/adaccount`,
anchored at both ends. PATCH and DELETE are still absent, so nothing that already exists on Meta
can be modified or removed from this backend. The distinction the audit drew is the one that
matters: a transport that can POST *anywhere* is a far larger surface than one that can create
*one kind of thing*. `test_the_transport_is_get_only_by_construction` was replaced rather than
quietly edited — its own docstring had named itself as the thing that must be deleted first.

Three properties carry the safety, and each is a test:

- **Everything sent is derivable from what was previewed.** Meta requires `end_advertiser`,
  `media_agency` and `partner`, which nobody chooses; they are derived from the batch's Business
  Manager id rather than invented at call time. A field sent to Meta that is not inside the
  preview hash would let an operator confirm one thing and have another created.
- **A timed-out create is `unknown`, never `failed`.** `failed` invites a retry, and a retry
  would create a second real ad account. A dropped connection maps the same way: it cannot prove
  the request never arrived. This is the opposite of the GET path, where a network error is
  retryable.
- **`reconcile_create` answers `None`, by decision.** Meta has no idempotency key for ad account
  creation, and matching by name is forbidden (A10.1 guardrail 14, A5 rule 31). So a timed-out
  create stays `unknown` until a person opens Business Settings and looks. An `unknown` that
  resolved itself to `succeeded` would be the worst defect this product could ship.

Sharing ad-account access and sharing a Pixel were left out of A10.2's scope and still raise.
Live batches remain capped at `META_WRITE_PILOT_MAX_ITEMS` (default 1) whenever the provider
reports `writes_are_real`.

**Building the capability is not permission to use it** (rule 22). **Verified 2026-09-14** by
counting rows: `meta_account_creation_batches`, `meta_account_creation_batch_items`,
`meta_access_share_batch*` and `meta_pixel_share_batch*` are all **0 rows**, so no create has been
issued or even attempted. Two prerequisites from the audit remain unverified: billing on the target
Business Manager, and how many of its ad-account slots remain — neither is checkable from this
workspace.

### 4h. The connection discovery workspace (O1.1)

O1.1 asked for a workspace keyed by Business Manager, at `/business-managers/{id}/…`. It was built
keyed by **connection** instead, and that is the one substantive deviation from the spec.

`business_managers` is the A1 registry — rows an operator typed or imported. No discovery data
hangs off it: `BusinessManagerDiscoveryRun` points at `meta_connections`, and the Business Manager
it read is a **string with no foreign key**. Counted on 2026-09-14 *before the first import*, the
registry held 0 Business Managers and 0 ad accounts, against 7 runs and 36 observations — which is
why a BM-keyed workspace would have 404ed on every URL on the day it shipped. **Re-measured
2026-09-14 after the first import: 1 Business Manager, 2 ad accounts.** The reasoning stands on the
measurement at design time; the registry is no longer empty, and the counts above are history, not
present state. The Business Manager is shown as an attribute of the
connection, which is what the schema says it is; when imports populate the registry, a BM-keyed
view becomes possible without moving any of this.

Two read-only additions were needed, and no more. Neither adds a column, a table or a call:

- **`source_edge` on each reconciliation row.** The edge was already stored on both observation
  tables and already displayed — as prose inside `detail`. Prose cannot be filtered and breaks on
  translation, so the field is now structured, and `null` rather than guessed for a row that came
  from the registry rather than from an observation.
- **`GET /meta-connections/{id}/discoveries`.** Paginated history of runs, serving the question
  the Overview answers for the latest run only: what did each look see, and could it be trusted.
  It carries **no reconciliation** — reconciliation is recomputed against today's registry, and
  pinning it to an old observation would put two moments side by side as if they were one.

The five endpoints in O1.1 §7B were not built: four are keyed by `business_manager_id` and would
be read models over rows that do not exist yet.

Add-to-Registry is reused unchanged, now reachable from the workspace's Ad Accounts tab as well as
from the connection card.

### 4i. One reader credential per Business Manager

A10 chose a long-lived system-user token, which is scoped to the business that created it. Measured
2026-09-11: such a token still reads a foreign Business Manager's *node*, and every asset edge
answers `200` with an empty list and no error, while `{bm}/system_users` refuses. That is why the
authority gate exists — and why one token cannot be the answer for two businesses.

Partner sharing does not close the gap, and the reason is in the code rather than in a guess: every
read discovery makes is on the Business Manager node itself (`{bm}/owned_ad_accounts`,
`{bm}/client_ad_accounts`, `{bm}/adspixels`, `{bm}/system_users`). Sharing assets from BM 2 to BM 1
makes them appear under **BM 1's** `client_ad_accounts`; BM 2's own edges stay unreadable. A
connection pointed at BM 2 keeps reporting `0 · Unknown`, honestly.

So the credential is keyed by Business Manager id, in server configuration:

```
META_ACCESS_TOKENS_BY_BUSINESS={"109796697343603":"<that business's token>"}
```

Keyed by BM id specifically because `meta_connections.business_manager_reference` already stores
that id — **the database learns nothing new and there is no migration**. Three designs that would
have needed one (an alias column, numbered slots, per-alias environment variables) were rejected in
`docs/AUDIT_BEFORE_BUILD_MULTI_TOKEN.md` §5. The per-alias variable design was rejected for a
concrete reason: pydantic loads `.env` itself, so an `os.environ` lookup would resolve differently
in local development than in production.

`resolve_reader()` returns `(token, reader_source)` and is the only place the choice is made.
Resolution is additive — configure nothing and behaviour is bit-for-bit what it was — and a
business's own entry is never passed over for the default. The fallback in the other direction is
kept deliberately: a system user can legitimately hold assets across businesses.

The API exposes `reader_source` — a name, never a value — and `token_configured` is computed per
Business Manager rather than as one global boolean. The audit also recorded a constraint worth
keeping: `SENSITIVE_NAME_FRAGMENTS` forbids any request field whose *name* contains `token`,
`secret` or `credential`, so no design that carries a credential's name in a request body was ever
available. This one carries nothing in a request body at all.

**The slice grants no access by itself.** Someone still has to create a system user inside the
second Business Manager and generate its token in Business Settings.

**O4 adds a second home (§4m).** The paragraph above stays true for server configuration; the vault
is the one deliberate exception, and it too carries nothing in a request body.

### 4j. Spend tracking, Meta read-only (S1)

**What it answers:** for each ad account, per day in the account's own timezone, how much Meta
reports was spent, in which currency, how fresh that number is, and whether it moved sharply
against its recent baseline or is approaching the account's spend cap. Not performance reporting,
not campaign budgets, not a forecast. Design A of `docs/AUDIT_BEFORE_BUILD_SPEND.md`.

```
dispatcher (cadence, OFF by default)          POST /ad-accounts/{id}/spend/refresh (owner)
        │ spend_sweep_pass                                  │
        └──────────────┬────────────────────────────────────┘
                       ▼
     spend_service.resolve_spend_connection  ── not_observable? stop, call nothing
                       ▼
     provider.read_account_spend  (real: GET act_<id> + GET act_<id>/insights; never POST)
                       ▼
     ad_account_spend_observations  (append-only; failed reads too, with failure_code)
                       ▼
     evaluate_account_safe(trigger=spend_observation)  ── SAVEPOINT, rule 15/21
                       ▼
     HealthFacts.spend ← spend_service.build_spend_facts (DB only) → 4 spend rules
```

**Who can be read.** An account is observable only with an external id, a Business Manager, a
non-archived **`production`** connection whose Business Manager (its own reference, else
`META_BUSINESS_ID` — `spend_service.connection_business_id` is the single statement of that
precedence and `meta_operations._business_id_for` delegates to it) matches, and a reader credential
from `resolve_reader`. Several qualifying connections for one BM: a connection naming the BM wins,
then the oldest. Fake and sandbox connections are **not** observable — a number no platform reported
must never appear as observed spend. `spend_service.provider_for_connection` is the single seam for
the provider; tests replace it, nothing in the suite can build the real one.

**Freshness, four states, never collapsed (rule 28):** `current` (a success within
`SPEND_OBSERVATION_STALE_AFTER_HOURS`, default 26), `stale`, `never_observed` (observable, no
success yet), `not_observable`. None of them is a "good" state.

**Days.** Pure logic in `services/spend_engine.py`. A day is Meta's `date_start` in the account's
`timezone_name`; nothing is converted to UTC. A day is *complete* in an observation only if that
observation was taken after the day ended locally; the newest such observation decides the day —
including deciding it has no row. The latest complete day is "yesterday" as seen from the latest
successful observation. A complete day without an insights row is `has_row=False`: never zero,
never summed, never in a baseline. Today's running day is carried apart as `today_partial` and no
rule reads it. No `timezone_name` (or one `zoneinfo` does not know) ⇒ no day-based answer at all,
`missing_input=timezone_name`.

**Rules** (`health_rules.py`, category `spend`, source `provider_observation`, registry 10 → 14):

| Rule | Severity | Fires when |
|---|---|---|
| `spend_observation_missing_or_stale` | attention | observable and `never_observed`, or `stale`, or the last 3 reads failed |
| `spend_change_vs_baseline` | warning | current read, known timezone, a row for the latest complete day, baseline = median of the ≤7 most recent earlier complete days with rows (≥ `SPEND_BASELINE_MIN_DAYS`=5), \|Δ\|/median ≥ 0.5 **and** \|Δ\| ≥ the currency's minimum (`SPEND_CHANGE_MIN_AMOUNT_JSON`, default VND 500000 / USD 20; no entry ⇒ never fires). One signal per day (`scope=day:YYYY-MM-DD`) |
| `spend_cap_approaching` | warning | `amount_spent_raw / spend_cap_raw ≥ 0.9`, both parseable, cap > 0. **Seeded disabled** (`HealthRule.enabled_by_default=False`): the fields' units are confirmed at the first live read, then the owner enables it with the existing `PATCH /account-health/rules/{key}` |
| `spend_currency_mismatch` | attention | Meta's currency ≠ registry currency (`scope=registry`), or insights rows disagree with the node (`scope=insights`) |

Contradictory currencies suppress both amount rules. No spend rule emits `unknown`; not firing never
produces `clear_signals` by itself. `amount_spent_raw` and `spend_cap_used_ratio` are in
`VOLATILE_EVIDENCE_KEYS`, so a cap signal is not superseded (and audited) on every read while the
condition is unchanged.

**The sweep** (`run_dispatcher.spend_sweep_pass`, `--spend-sweep` for one pass by hand). Due =
observable and (`never_observed` or `stale`). Order: never attempted first, then oldest attempt —
so a permanently failing account cannot starve the rest. `SPEND_SWEEP_BATCH` accounts per
workspace. `identify()` once per connection per pass for `read_as`. A `rate_limited` read stops that
connection for the rest of the pass (remaining accounts → `due_remaining`); no sleep, no retry.
Each workspace commits with one audit row `spend.observations_recorded` (counters + account ids).
One `OperationalRun(kind=spend_sweep)` per pass with `never_observed, stale, observed, failed,
rate_limited, not_observable, due_remaining, workspaces`; `PARTIAL` if anything failed or was
limited. `failed` excludes `rate_limited`, which has its own counter.

**Not written by S1:** `AdAccount.last_synced_at`, `currency`, `timezone` — a spend read must not
move readiness. `meta_graph_transport.py` is unchanged (rule 20).

**Calls.** Two GETs per account read (+1 `me` per connection per sweep pass). Measured rate-limit
behaviour: **none yet** — no live read has been made.

### 4k. Meta account status, read-only (S2)

**What it answers:** for each ad account, what `account_status` Meta last returned (with
`disable_reason`), when, how fresh that is, and whether it differs from the status the team
recorded. Design A of `docs/AUDIT_BEFORE_BUILD_ACCOUNT_STATUS.md`: interpret what S1 already
stores. **No new GET, no new transport, no migration, no new setting.**

```
spend observation (sweep / refresh, §4j)   — observed_account_status / observed_disable_reason
        ▼                                     are stored on every row, failed reads included
spend_engine.assemble ─► SpendFacts.platform_status (PlatformStatusFacts)
        │                  newest row WITH a code · previous different code · since · freshness
        ▼
HealthFacts.platform_status  ─► 4 rules (platform_status.py allowlist: code → state)
        ▼
sync (open / unchanged / supersede / resolve) ─► A3 alert ─► notification plan (unchanged)
```

**Vocabulary** (`services/platform_status.py`, pure, not a DB column): `PlatformAccountStatus`
from an allowlist of Meta's documented codes (1, 2, 3, 7, 8, 9, 100, 101); every other present
value — 201/202 (filter values), other numbers, non-digits, leading zeros, over-long — is
`unknown`; a missing code is `None` ("not observed"). Only `"1"` is `active`. `BLOCKING` =
disabled/closed/pending_closure (critical — `pending_closure` decided 2026-10-27), `PENDING` =
unsettled/pending_settlement/in_grace_period/pending_risk_review (warning). `PlatformDisableReason`
(16 Meta names + `unknown`) is explanatory only.

**Facts.** `assemble_platform_status` runs inside `spend_engine.assemble` on the same observation
list (no extra query in the usual path). The latest *coded* row may be a failed read — the node
answered — which is deliberately different from `latest_success`. When the 21-day / 200-row window
holds no coded row, `older_answers_any_age` fetches the newest one however old, in the **same single
query** S1 used for "latest success however old" (`UNION ALL` of two `LIMIT 1`s), so a very old
"disabled" reads `stale`, not "not observed". An account that is no longer observable keeps its last
word with freshness `not_observable` (losing the reader is not a recovery).

**Rules** (registry 14 → 18, all enabled by default, `source_type=provider_observation`):
`platform_account_status_blocking` (critical, any age), `…_pending` (warning),
`…_unrecognised` (attention, `data_quality`), `platform_vs_recorded_status_mismatch` (attention,
only on a `current` observation; never compares a registry `unknown`/`warning`/`archived` or a Meta
`unknown`). Evidence messages carry no timestamp, and the per-read keys (`observation_id`,
`observed_at`, `observation_status`, `observation_failure_code`) and window-sliding keys
(`previous_*`, `since_observed_at`) are in `VOLATILE_EVIDENCE_KEYS`, so the same code on every read
is one unchanged signal; a different code or reason, or `current → stale`, supersedes once — alert
updated, re-sent only if severity rises. Return to `1` resolves through the engine ("The source
condition is no longer true."); a pending delivery is cancelled at dispatch; no recovery message
(A3 v1).

**Surfaces.** `GET …/spend` full block; compact block on list and detail items (list: still two
queries for the whole page — one statement unions the newest-success and newest-coded `DISTINCT ON`s);
`platform_status_counts` on `/spend/summary`; a block in the extension summary. Frontend colour lives
only in `frontend/src/lib/platformStatus.ts`; **no state is `positive`**, `active` included, and
every badge shows "per Meta · <time>". "Record Meta status in the registry" (owner/admin) opens the
existing edit drawer pre-selecting `disabled`/`active` only; the person saves — health never writes
`AdAccount.status`, readiness or preflight (rule 11).

**Latency** is S1's: a healthy account is re-read once `SPEND_OBSERVATION_STALE_AFTER_HOURS` passes
(default 26 h; production is to use 2 h for "≤ ~3 h", decided 2026-10-27, not yet applied), and only
while the sweep runs. Behaviour of Meta toward a disabled account's node is **unmeasured** — no live
read has been made.

### 4l. Scheduled discovery and automatic import, Meta read-only (O3)

**What it answers:** when a Business Manager's owner shares a new ad account into the hub, the
product notices on its own, adds it to the registry (if the workspace owner allowed that), and S1/S2
start following it — without anyone pressing a button, and without anything ever being written to
Meta. Design A of `docs/AUDIT_BEFORE_BUILD_O3_AUTO_IMPORT.md`, owner decisions §9.

```
release: DISCOVERY_SWEEP_EVERY_N_PASSES > 0  (0 = off, default)      owner: PATCH …/automation
        │                                                              (auto_discovery_enabled,
        ▼                                                               auto_import_enabled; audited)
run_dispatcher.discovery_sweep_pass ── per workspace, SystemAuditLogService (actor_id NULL,
        │                              metadata.actor = "system:discovery_sweep")
        ▼
discovery_sweep.select_due_connections  ── production + auto_discovery_enabled (query) +
        │                                  reader_for_connection; latest run older than 24 h
        ▼ (per connection, SAVEPOINT)
MetaDiscoveryService.validate → discover_assets   (trigger=scheduled_sweep, created_by NULL)
        │  rate_limited → stop that credential's budget for the rest of the pass
        ▼
reconcile_ad_accounts(run)
   matched ─────────────► already_in_registry (untouched)
   missing_in_registry ─► archived row?  → archived_returned (never imported, never restored)
                          auto_import off → awaiting_import
                          else SAVEPOINT import_ad_account(automatic=True) → imported | conflict
   missing_from_latest ─► not_returned_complete (signal only — reachable only from `complete`)
        ▼
evaluate_account_safe for the BM's registry accounts (trigger=discovery_sweep) → rule 19
        ▼
summary alert (≤ 1 per pass per connection, AlertSourceType.DISCOVERY_SWEEP, a3-v1-summary)
        ▼
OperationalRun(kind=discovery_sweep) + audit meta_discovery.sweep_pass_recorded per workspace
```

**Two switches, two people.** The cadence is a release decision; the per-connection flags are the
owner's named decision, stored with `automation_enabled_by/at` (migration `0017`, the only schema
change) and audited as `meta_connection.automation_changed` with the real actor. Neither alone
reaches Meta or writes the registry. `fake`/`sandbox` connections are refused by the PATCH (409) and
excluded by the sweep's own query, so the seeded fake inventory can never reach the registry.

**One eligibility predicate.** `spend_service.reader_for_connection` (production, not archived, a
Business Manager id, a reader credential) is shared by S1's `_connections_by_business` and O3's
selection, and `discovery_sweep.automation_eligibility` reports it as `eligible`/`ineligible_reason`
on every connection response. A future reader source (mb-connect) is a branch of `resolve_reader`,
not of the sweep. The provider is built per connection per pass through the single seam
`spend_service.provider_for_connection`; nothing caches a credential across passes.

**Import is the person's import.** The sweep calls the same `MetaDiscoveryService.import_ad_account`
as `POST …/imports` — same uniqueness guard, same checklist, same `unknown` readiness, same BM-hub
mapping (so S1 finds a reader for the new account at once and the next spend pass reads it). Only
the provenance action differs (`meta_discovery.ad_account_auto_imported`, with `decision`,
`trigger`, `owner_business_reference/name`), and it is now written *before* the health evaluation so
the planner can see it. The owning Business Manager of a client account comes from
`business{id,name}` on the ad-account edges (**[CHƯA KIỂM]** against the hub's token); it is
provenance only — no BM row is created for it (variant D rejected: the account would become
`not_observable`). Coverage and authority still do not gate import; they gate absence.

**Absence → one attention rule, never an archive.** `account_not_returned_by_latest_discovery`
(registry 18 → 19, `data_quality`, `provider_observation`) reads `HealthFacts.discovery`, assembled by
`services/discovery_facts.py` from stored runs only: the latest usable **production** run of the
account's Business Manager inside `DISCOVERY_STALE_AFTER_HOURS`, excluding runs read by the fake
identity (a production connection with no reader still falls back to the fake provider in the
router). It fires only when that run's ad-account coverage is `complete` and the account is not in
its observations; a newer partial run silences it. `discovery_run_id`/`discovery_completed_at` are in
`VOLATILE_EVIDENCE_KEYS`, so a daily repeat is one unchanged signal. The router's 24 h constant
`DISCOVERY_STALE_AFTER` became the setting, so the badge, the sweep and the rule agree.

**Storm control.** (1) One summary alert per pass per connection, only when something is new: any
import, or a changed fingerprint of the standing conditions (awaiting import, archived-but-returned,
not returned, new Pixels). A changed summary resolves the previous one (`newer_summary`); a summary
whose conditions cleared is resolved by source. Severity `warning`, so it follows the existing
policy (§9 8.3, no new column); template `a3-v1-summary` — at most 10 ids, no account names, owner
BM ids for client accounts. (2) `NotificationPlannerService` skips a `warning` delivery with
`skip_reason=auto_import_grace` when the account has an `ad_account_auto_imported` audit row within
`AUTO_IMPORT_TELEGRAM_GRACE_HOURS` (24); never for `critical`, never for an account a person
imported. The alert stays open and counted. Consequence, stated: under A3 dedupe, rule 9's warning
for such an account is not sent on its own later unless it escalates.

**Failure isolation.** One SAVEPOINT per connection (a provider exception rolls back that
connection's run and counts `failed`), one per imported account (a `ConflictError`/`IntegrityError`
race counts `conflict`), one around the summary alert (rule 21). Each workspace commits with its audit
rows. `OperationalRun` is `PARTIAL` on any failure, rate limit or conflict.

**Calls.** About six GETs per connection per run; hub model = one connection ≈ six GETs a day.
Measured live: **none** — no Meta read has been made with this code.

### 4m. Stored Meta readers: Facebook Login for Business and the credential vault (O4)

Design: `docs/AUDIT_BEFORE_BUILD_O4_USER_TOKENS.md` §7b; owner decisions §14. Rules 1, 20, 40 were
reworded for it (verbatim §7c).

```
owner ─POST /meta-reader-credentials/connect/start {label, bm}──▶ sign_state (vault key, TTL 600 s)
      ◀── {url: facebook.com/{v}/dialog/oauth?client_id&redirect_uri&state&config_id&response_type=code}
browser ── Meta dialog (a real person consents; cookies stay in their browser) ──▶
Meta ──GET /meta-reader-credentials/callback?code&state (public, rate-limited by address)──▶
   verify_state → owner still owner → GET oauth/access_token (no bearer) → GET debug_token (app token)
   refuse: app_mismatch | invalid_token | scope_missing | scope_too_broad (ads_management) → 302, nothing stored
   store: encrypt → meta_reader_credentials (pending_verification) → verify in a SAVEPOINT
      system_user: {bm} node + {bm}/system_users     user: me/businesses
      → active, bind/create the BM's production connection (O3 switches off) → 302 ?meta_login=ok
```

**Modules.** `core/secret_vault.py` is the only module importing `cryptography` and the only one that
encrypts or decrypts (Fernet; `VaultNotConfiguredError` when the key is missing or malformed — never
plaintext; `SecretDecryptionError` when the key changed). It also signs the OAuth `state`.
`services/meta_reader_credentials.py` holds the lifecycle: connect, callback, verification, check,
renewal attempt, revoke, owner switch, alerts. Its one seam, `graph_transport(settings, token)`, returns
the existing `MetaGraphTransport` — **no new outbound module** (rule 20). The transport gained no
method: `oauth/access_token` is the one GET path allowed without a bearer, and `GraphResponse` now
carries Graph's `error.code` / `error_subcode` as integers (never `error.message`). uvicorn's access
log line is cut at `?` so the callback's `code` never reaches a log.

**Data.** `meta_reader_credentials` (`0018_o4_reader_credentials`): label, `kind` (from
`debug_token.type`), `status` (`pending_verification → active → reconnect_required`, `revoked`
terminal; `expiring` is derived, not stored), `encrypted_secret` (nullable; cleared on revoke),
granting id/name, allowlisted scopes, issued/expires/data-access-expires, last verification and its
outcome code, `reconnect_reason` code, `businesses_seen_json`. `meta_connections.reader_credential_id`
(FK RESTRICT, nullable; constraint named `fk_meta_conn_reader_credential` because the convention's
name is 64 characters).

**Precedence (`resolve_reader`, rule 40).** `credential=None` → env exactly as before. `active` →
decrypt, `vault`. Anything else → `("", vault_reconnect_required)`. `include_unverified=True` opens a
`pending_verification` credential for verification only. At Business Manager level
(`spend_service.reader_map`): rank 0 vault-active, 1 own-BM env, 2 inherited env; once any connection of
a BM is vault-bound, a non-vault reader may not read it — the BM is `not_observable` with
`reader_reconnect_required`. `provider_for_connection` decrypts when the provider is built and nothing
caches it across passes; the spend sweep asks `identify()` once per credential per pass.

**Watching (`credential_check_pass`).** Off by default. Per credential: `debug_token` (1 GET); a
pending one also re-runs the binding verification (≤ 2 more); an active user token either lists
`me/businesses` or, inside `CREDENTIAL_RENEW_BEFORE_DAYS`, tries `fb_exchange_token` + `debug_token` on
the result and keeps it only if the expiry moved later. A failure to *ask* (rate limit, timeout, our
app token refused) never kills a credential; only Meta's verdict on the token does. Alerts:
`AlertSourceType.READER_CREDENTIAL`, no ad account, keys `reader_credential:{id}:reconnect` (critical,
one per death — the reason is in the snapshot, not the key, so a change of reason does not page twice),
`…:expiring:{date}` (warning), `…:not_listed:{bm}` (info). Template `a3-v1-credential`: label, kind,
granted-by, reason code, expiry, affected connections/accounts, a Settings link — no field a token
could travel in. Reconnecting resolves the critical alert; revoking resolves all of them.

**What it cannot do.** Remove the app or system user at Meta (no DELETE); rotate the vault key; prove
2FA is on; read `ads_management`-scoped tokens (refused by design).

## 5. Security model

| Control | Implementation |
|---|---|
| Authentication | JWT (HS256), PBKDF2-HMAC-SHA256 password hashing (260k iterations, stdlib — no compiled dependency on the VPS) |
| Authorization | `WorkspaceAccessService`; every `/api/v1` route resolves the workspace from the membership |
| Cross-workspace probing | A foreign row is reported as `404`, never `403` |
| Secret rejection | `StrictPayload` scans request bodies recursively and refuses secret-named fields with `forbidden_field` |
| Credential-shaped values | Reference fields refuse connection strings, `user:pass@host` forms and bearer strings |
| Redaction | One recursive redactor guards logs **and** audit payloads; `password_hash` is dropped from snapshots |
| Audit integrity | Append-only table, no mutation endpoint, written in the mutation's transaction |
| Transport/headers | CORS allowlist (no wildcard), `nosniff`, `DENY` framing, `no-referrer`, `noindex` |
| Frontend | Only `VITE_API_BASE_URL` reaches the bundle; the compose build uses same-origin (`""`) |
| Health evidence | Built from allowlisted fields per rule and passed through the same recursive redactor before persistence; signal action payloads go through `StrictPayload`, and `evidence_reference` refuses credential-shaped values |
| Health authorization | Every health route resolves the workspace from the membership; a foreign signal or account is reported as `404`. Backfill is owner-only and requires explicit confirmation |
| Bot token | `TELEGRAM_BOT_TOKEN` is server-side only. It is never persisted, never returned, and the redactor masks any key containing "token" before a log or audit row is written. The API exposes a boolean capability instead |
| Recipient | An owner-managed chat reference on the policy row, validated to be a chat id or `@name`; a token-shaped value is refused. It is masked in every response |
| Outbound surface | Exactly one module may make a request, to the configured Telegram API base only. No per-alert recipient, no caller-supplied message body, no arbitrary URL |
| Deep links | Only a configured public HTTPS URL is emitted; localhost, private ranges and bare hostnames are dropped |
| Production configuration | Validated at startup. A production process **refuses to boot** with a missing or placeholder secret, a wildcard CORS origin, `telegram` transport without a token, a non-HTTPS public URL, or the documented pilot credential. Findings carry a code and a sentence, never the value (A4) |
| API surface | `/docs`, `/redoc` and `/openapi.json` are off in production: the schema is a map of the whole API (A4) |
| Network exposure | Database, API and dispatcher have no host port; `web` binds to loopback by default; TLS lives at the edge (A4) |
| Container hardening | Non-root user, read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, explicit immutable image tags, no secret in any image layer (A4) |
| Docker socket | Never mounted into an application container (A4) |
| Extension session | A separate `token_use: "extension"` token, shorter-lived, refused by every dashboard route, and revocable by row rather than by expiry (A5) |
| Extension payloads | No workspace id, no credential-like field, no raw URL. The event type is an allowlist and the severity is decided server-side (A5) |
| Extension permissions | `storage`, `sidePanel`, `activeTab` and three path-scoped hosts. No cookies, request interception, tab enumeration, scripting or `<all_urls>` (A5) |

The backend is the final enforcement point. Client-side omission is never trusted: the tests
prove the API refuses a secret field even when the UI has no input for it.

## 5b. Rate limiting

A token bucket per (policy, identity), held in process memory.

**Two policies.** Credential exchange (`/auth/login`, `/extension/connect`) is keyed by client
address, because there is no trustworthy subject yet and keying on the submitted email would
let anyone lock out a named operator. Everything else is keyed by the subject of a
signature-**verified** token, falling back to the address. An extension installation is part of
the key, so two browsers signed in as one operator do not starve each other.

**Why a bucket, not a fixed window.** A fixed window permits the full allowance in the last
second of one window and again in the first second of the next — double the intended burst,
exactly when an attacker is trying. A bucket refills continuously and yields an honest
`Retry-After`.

**Why in-process.** The deployment has no Redis and adding one would be a new service, a new
failure mode and a new backup, for a limiter whose job is to blunt brute-force and runaway
clients. The cost is stated rather than hidden: the limit is per process, so
`RATE_LIMIT_PROCESS_COUNT` divides the configured allowance to make the documented number the
one an operator gets, and a production configuration above one raises a warning. It is not a
distributed limiter and nothing claims it is.

**`X-Forwarded-For` is opt-in.** With `RATE_LIMIT_TRUSTED_PROXY_HOPS` at 0 the header is
ignored entirely, because a client sets it itself and would otherwise mint a fresh bucket per
request. Above 0, the address is counted from the right — the rightmost entry is the one the
nearest proxy observed; everything further left is client-supplied. Leaving it at 0 behind a
real proxy makes every caller share one bucket, so production warns about that too.

**The image must not pre-empt this.** `uvicorn --proxy-headers --forwarded-allow-ips "*"` sets
`always_trust`, and uvicorn then takes the **first** `X-Forwarded-For` entry — the one the client
wrote — and overwrites `request.client.host` with it. The limiter would key the login bucket on a
value the attacker chooses, and a fresh bucket per request makes the bound decorative. The API
image therefore runs uvicorn **without** proxy headers; nothing here reads the request scheme or
builds an absolute URL, so they buy nothing to offset it. A test asserts the flags stay out of the
Dockerfile. The edge nginx sets `X-Forwarded-For $proxy_add_x_forwarded_for`, which appends the
peer it saw, so the rightmost entry is the trustworthy one — which is what counting from the right
by `RATE_LIMIT_TRUSTED_PROXY_HOPS` reads.

**Bounded memory.** Buckets are capped and evicted, idle-first then least-recently-used, so the
limiter cannot become the exhaustion it prevents. Eviction is always generous — an evicted
caller gets a fresh, full bucket — so it can never lock anyone out.

**Never limited:** `/health/live` and `/health/ready`. A limited probe converts a busy minute
into a restart loop.

## 5c. How the frontend finds the API

The bundle reads its API base at **runtime**, from `/config.js`, which nginx writes from
`API_ORIGIN` when the container starts (`frontend/default.conf.template`, rendered by the
official image's envsubst step). It is not a build argument: on a platform that assigns a
subdomain, the API's address does not exist when the image is built, and a baked-in origin can
only be changed by rebuilding. `window.__ADSOPS_API_BASE__` wins; the old
`VITE_API_BASE_URL` remains as a fallback so a locally built bundle still works.

An empty `API_ORIGIN` means **same origin** — correct when something in front proxies `/api` to
the API, as the production compose's edge nginx does. A non-empty one means the browser calls
the API directly, which is what a platform deploying each part as its own site needs.

**Why the browser calls the API directly rather than through this server.** Proxying `/api`
onward would put three proxies' worth of `X-Forwarded-For` in front of the API — but the API is
also reachable directly, so a caller could send it a *shorter*, self-authored chain and the
API's configured hop count would land on a value the caller chose. The rate limiter keys the
login bucket on that address (§5b), so the brute-force bound would evaporate for anyone who
skipped the frontend. One proxy on every path is what keeps
`RATE_LIMIT_TRUSTED_PROXY_HOPS=1` true regardless of how the API is reached. The cost is that
`CORS_ORIGINS` must name the frontend origin, and CSP `connect-src` must name the API origin —
both are configuration, and both fail loudly rather than silently.

## 5d. F1 — Facebook account profiles

`PersonalAccountReference` gains `owner_member_id`, `two_factor_method`, `vault_reference`, `email_hint`,
`email_ciphertext` and `recovery_note`. `personal_account_business_links` links a profile to a Business Manager
(`role`, `linked_at/by`, `unlinked_at/by`; history is never deleted). `meta_reader_credentials` gains
`personal_account_reference_id`; `users` gains `reveal_pin_hash`, `reveal_pin_failed_count`, `reveal_pin_locked_until`.

An ad account's "who do I sign in as" list is derived: the direct personal reference plus every active profile linked
to its Business Manager; none known is an empty list, never a guess. `core/secret_vault.py` encrypts the email only;
`RevealPinService.verify` locks the user row so concurrent guesses are counted. Holder assignment and email storage are
owner/admin only; Business Manager reads and link changes obey `ctx.visible_business_manager_ids()`.
Frontend: `pages/FacebookAccounts*.tsx`, `components/facebook/*`, tone in `lib/readiness.ts`, strings in `i18n/f1.ts`.

## 6. Deployment

`docker-compose.yml` runs three services — `db`, `api`, `web` — each with a memory limit and a
health check. The API container runs `alembic upgrade head` before `uvicorn` with a single
worker. nginx serves the built SPA and proxies `/api` and `/health` to the API, so the bundle
carries no cross-origin base URL.

Backup/restore is a standard `pg_dump` of the `db_data` volume; migrations are forward-only and
verified on a clean database by the test session itself.

## 6b. A1 storage detail confirmed during the A2 audit

SQLAlchemy's `Enum(native_enum=False)` persists the enum **name**, so the database holds
`OPERATIONALLY_READY` while the API always serialises `.value` (`operationally_ready`). The
external contract is lowercase and covered by tests. Any hand-written SQL that filters on these
columns must bind the enum member, not a lowercase string — A2's health filters do exactly that.

## 7. Deliberately rejected designs

- **Numeric risk score** — a single number hides uncertainty and implies a safety claim the
  product must never make.
- **Browser-first platform** — the VPS cannot host browser workloads, and the registry problem
  does not need them.
- **Proxy-as-security** — a proxy reference proves nothing about account stability; it is
  optional metadata that can never make an account ready.
- **Direct bulk-operation engine** — mutation capability without a confirmation and audit
  foundation is exactly the thing A1 exists to prevent.

Rejected again in A2:

- **One health score replacing readiness** — readiness and open issues are different questions,
  and a number hides cause, uncertainty and the A1 guarantees.
- **ML restriction prediction** — there is no authorised basis for it; it would produce confident
  claims with nothing behind them.
- **Auto-remediation from a signal** — A2 mutates no platform asset. Every action is manual and
  recorded.
- **Browser/proxy telemetry as a health input** — environment metadata is not evidence about an
  account, and collecting it would cross the product's boundary.
- **User-authored dynamic rule code** — a security, correctness and auditability risk; the typed
  registry gives the same expressiveness with none of it.

Rejected in A5:

- **Reusing the dashboard token in the extension** — it would put a token that can change
  readiness into browser storage.
- **Name or fuzzy account matching** — on a 30-account workflow a wrong match is worse than no
  match, and the whole point of the extension is to stop acting on the wrong account.
- **Sending the full page URL** — the account id is worth having; the query string it arrives in
  is not, and it can carry session parameters.
- **Any control that acts on Ads Manager** — that would make this a remote control for
  advertising assets rather than a context viewer.
- **A bare `https://www.facebook.com/*` host permission** — it would put the content script on
  the operator's feed and Messenger for no benefit.
- **A host permission for the API origin** — it would let the extension bypass CORS. Ordinary
  CORS plus the API's exact-origin allowlist is the smaller privilege.
- **Blocking the operator** — the guard records a decision; a checklist that claimed to prevent a
  mistake it cannot see would be a false promise.

Rejected in A4:

- **Migrating on container start** — convenient, but it replays schema changes unattended
  during a crash loop, with no backup in front of them.
- **A systemd timer or cron for the dispatcher** — unavailable on the targets this project can
  actually deploy to.
- **Mounting the Docker socket for container metrics** — host compromise in exchange for a
  restart count.
- **A monitoring stack by default** — the target host has no headroom.
- **A scripted production restore** — a one-command database overwrite is a foot-gun that
  eventually gets run by accident.
- **Automatic schema downgrade during an incident** — it deletes rows the running release
  already wrote.
- **Enabling real Telegram dispatch automatically after deployment** — the first real send
  requires a controlled test and separate explicit approval.

Rejected again in A3:

- **Sending Telegram inside the health-evaluation transaction** — a network call would slow or
  fail the source transaction and make duplicate sends possible when its outcome is uncertain.
- **Celery/Redis solely for notifications** — a broker for a handful of messages a day, on a VPS
  with no headroom.
- **Client-side Telegram calls** — would expose the bot token and let a browser choose the
  recipient and the message.
- **Telegram bot commands for operations** — a remote-control path into advertising assets, which
  is the opposite of what this product is for.
- **A message per evaluation** — alert fatigue, and operationally harmful. A3 sends only new or
  escalated conditions, plus bounded retries.


### Slice F2 — Alert-to-Identity Derivation & Remediation Checklists

- `GET /api/v1/alerts` batch-resolves `FacebookIdentityService.identities_for_accounts` for all distinct `AdAccount` rows on the current page in bounded SQL queries (preserving the A3 performance budget).
- `remediation_checklist_for_alert(alert)` in `app/services/alert_rules.py` maps `alert.source_snapshot_json["rule_key"]` (or `alert.source_type`) to a deterministic tuple of operator steps without any platform-mutation claims or banned words.
- `NotificationPlannerService._payload` snapshots `login_identities` (allowlisted to `label`, `owner_member_name`, `two_factor_method`, `vault_reference`, `via`, `role` — no `email_hint` or `email_ciphertext`) and `remediation_checklist` into `payload_snapshot_json`, which `NotificationDispatcherService._render_account_message` renders via `notification_templates.render`.


## Slice F3 — `business_users` Discovery, Reconciliation & Access-Drift Alerting
- Migration `0020_f3_business_users`:
  - `discovered_business_user_observations`: lưu `external_user_id`, `display_name`, `role`, `source_edge`, `safe_metadata_json`.
  - `business_manager_discovery_runs`: thêm `business_user_required_edges_json`, `business_user_coverage_json`, `business_user_coverage_status`.
  - `personal_account_business_links`: thêm `external_business_user_id` (`String(120)`, nullable).
- `MetaDiscoveryService.reconcile_business_users`, `confirm_business_user_link`, và `evaluate_business_user_drift_alert`.
- Frontend `BusinessUsersSection.tsx` hiển thị danh sách người trong BM, gợi ý khớp hồ sơ FB và nút xác nhận nối 1 chạm.


## Slice C1 & C2 — Budget Pacing Engine & Alert Derivation
- Migration `0021_c1_client_budget_and_pacing`: adds nullable `client_name`, `planned_daily_budget_raw`, and `planned_monthly_budget_raw` columns to `ad_accounts`.
- `evaluate_budget_pacing` in `app/services/spend_engine.py`: pure, deterministic calculation operating on decimal strings in the account's native currency (`BudgetPacingFacts`), keeping missing daily rows separate from `0` and never combining currencies.
- `from_budget_pacing` in `app/services/alert_rules.py` and `AlertDerivationService._candidates` in `app/services/alert_service.py`: derives `AlertCandidate(alert_key=f"budget_pacing:{account.id}", source_type="health_signal", rule_key="spend_budget_pacing_drift")` whenever an unarchived account with configured budgets is in `overspending`, `approaching_monthly_budget`, or `underspending`, and auto-resolves the alert when the condition clears.

## P0 inventory transport — 2026-11-26

fetch_facebook_identity_and_businesses retains its success tuple but rejects malformed/error responses, missing identity IDs, invalid/repeated cursors and page-limit exhaustion. Pagination reconstructs the fixed me/businesses path; provider next URLs are never followed. No model/schema changes. This does not resolve the separately documented manual-token/identity-merge issues.

### P0 test safety and retirement — 2026-11-26
Legacy manual-token import implementation removed; StrictPayload rejects secrets before the tombstone executes. UI no longer offers manual token capture. PostgreSQL destructive fixtures now require ENVIRONMENT=test, ADSOPS_ALLOW_TEST_SCHEMA_RESET=1 and a *_test database; isolation must still be verified by operator. CI opts in only for its ephemeral PostgreSQL service. This is not a migration or production configuration change.

## P0 Telegram credential boundary (local, 2026-11-26)
Legacy workspace Telegram credentials are no longer read/decrypted/reserialized. Resolver takes server configuration only; workspace enable/chat/notification choices remain. Old audit records are preserved, not copied into new config audit. Requires server credential configuration before deployment if production depended on legacy workspace credential; no automatic secret migration. Backup/restore scripts fail closed with checksums and strict SQL (see updated runbook).

P0 continuation (local, 2026-11-26): restored Overview T1 attention/error/readiness/Meta-freshness/discovery permission surfaces using existing components, Accounts T2 default columns and saved-preference fallback, and Alerts delivery/notified visibility. Existing telemetry/navigation retained. Proxy safety note restored. Historical navigation/Settings selectors reconciled with current functionality; final suite result recorded in P0 execution report. Not deployed.

## P2 CSV evidence boundary — 2026-11-26

The existing Accounts export uses the current authorized account payload; no new query or backend export service. Unknown money/currency must remain unknown in serialization, without Number/parseFloat conversion. Existing balance and currency source precedence stays unchanged. No model, API or migration change. See docs/AUDIT_BEFORE_BUILD_P2_CSV.md for the approved slice and verification status.

## P1-I1 implementation boundary — in progress, 2026-11-26

New email registry is independent of Facebook PersonalAccountReference. Contact encryption remains inside secret_vault; workspace blind-index uniqueness requires a dedicated key, no JWT/plaintext fallback. Owner/admin and assigned active buyer only; PIN reveal, scope locks, version preconditions and redacted same-session audit are required. Additive migration/API/UI work is local and not certified until verification; see P1 contract and execution tracker.

P1-I1 integration update: registry-only eligible-members projection completes owner/admin assignee selection without changing generic team permissions. CORS permits If-Match and exposes ETag. These are local source changes, not deployed; see execution tracker for final verification and remaining staging/release gates.

## Approved follow-up source work — 2026-11-26

CSV now collects all filtered authorized pages with a 10000-row cap and fails closed on detected partial/inconsistent data; textual spreadsheet formulas protected, valid raw numeric precision preserved. Canceled email form/admin responses cannot close newer dialogs; original-scope cache refresh retained. P1-I2 adds default-off registry-only in-app due attention stored in existing AlertPolicy, migration0028; no outbound or provider automation. These source changes are not deployed. See P2_CSV_EXPORT_CONTRACT.md and P1_I2_CONTRACT_ADDENDUM.md; final test evidence in TEST_LOG.md, PG/staging release gates remain.

CI P1 hardening (2026-11-28): Page draft archival uses existing archived_at and
same-transaction audit, preserving links/history. Retainer remains event-derived:
archive appends an updated event carrying existing ARCHIVED status; the existing
reader excludes it. No new persistence model/migration. See
`docs/AUDIT_BEFORE_BUILD_CI_P1_GUARDS.md` for unresolved auth exception policy.


### CI P1 auth contract hardening — 2026-11-28
Five existing auth protocol bodies are deliberately documented under CLAUDE rule 1
(nine total exceptions), each with extra=forbid. Exact model identities, routes,
methods and complete fieldsets are guarded; ordinary bodies still use StrictPayload.
No auth endpoint, password policy or plaintext persistence contract is widened.
Lifecycle/allowed-field evidence: docs/AUDIT_BEFORE_BUILD_CI_P1_GUARDS.md.
Offline checks do not establish PostgreSQL or deployed behavior.

### Final identity/CSV boundary — 2026-11-28
`_sync_workspace_pages_from_meta` retains archived rows in its workspace-filtered
external-ID index to prevent duplicate import. Its upsert rejects tombstones
before BM creation, metadata changes, audit or counting; archived node refresh
is skipped and link creation guards archived/workspace identity. No Page name
attachment or automatic restoration. The existing CSV serializer uses strict
boolean evidence and existing i18n unknown wording; nullable `bm_verified` is
represented in its frontend type. No schema/service/endpoint additions.

### 2026-11-30 — Bounded dispatcher transaction isolation (local source)

`run_loop` catches each due job independently in the original order. `one_pass`
keeps FOR UPDATE SKIP LOCKED claims locked through the workspace batch's sends,
attempts and audit, then commits before counting its outcomes or starting another
workspace. A failed workspace rolls back and later workspaces still run. The final
OperationalRun is separate from previously committed workspace evidence and uses
FAILED when every attempted workspace fails, PARTIAL for mixed/error outcomes.
The operational summary allowlist includes workspace_failures and delivery_errors.
No service-internal commit was added; owner HTTP dispatch keeps its request boundary.
No schema/protocol change. A crash/flush/commit error after provider acceptance can
still cause retries/duplicates, including within a workspace batch. Lease expiry is
not proof a send failed; this is bounded isolation, not exactly-once delivery.

## READ_RESILIENCE — 2026-11-30

The existing API client's full-operation abort race now defaults GET reads to 30s, with explicit timeout overrides and external signal cleanup. Overview and both spend-summary consumers forward query signals. Discovery reads inherit the deadline but their cancellation wiring is unchanged. Early-risk uses row_number partitioned by account, ordered observed_at DESC then id DESC, after the same workspace/account/succeeded/non-archived filters; the outer ORM select returns rank 1 only. Result transfer/materialization is bounded by requested account count; database history scanning/sorting cost remains unmeasured. No index/schema change.

### Readiness read path consistency — 2026-11-30

`ReadinessRollupService.current_batches` keyset-scans visible active accounts by UUID
in batches of 200 with a single evaluation timestamp per scan. Summary consumes every
batch and counts scoped archived accounts separately; board filters computed results
before taking its page. `evaluate_many` loads checklist, evidence, events and active
links in at most four bulk queries, with workspace predicates. Evidence precedence is
shared with mutation recomputation but applied to detached item projections on reads.
`evaluate(persist=False)` delegates to that read path; mutation persistence remains explicit.
The summary shape and inventory semantics are unchanged. Exact evaluation still costs
O(visible accounts + their facts); one account can have unbounded evidence/events, and
large visibility sets still produce large IN predicates. Separate requests do not share
a transaction snapshot, so concurrent changes/time boundaries can change results.

### FP-UI presentation boundary (2026-11-30)
Assets embeds FanpageControlCenter; FanpageEvidence reuses i18n and muted tokens to
show internal values without Trust percentages/default confidence. Backend summary
heuristics, counts, routes, browser handlers, auth and confirmation behavior are unchanged.
Dashboard route/sidebar/backend/extension Group search found no Group management/join
wiring; desktop browse_groups maps to /groups/feed/ (source remnants, not a capability).
Release stamp handling was inspected only: SystemStatus renders release_version from
backend configuration (default unknown). No SHA override. Runtime spend, backup/revision
and retired browser execution issues remain open; see the narrow audit document.

2026-12-02 — Desktop P0 adds process-local identity evidence bound to token/backend/email, verified through auth/me; failed candidate login preserves the current session. See [P0 report](docs/DESKTOP_P0_AUTH_REPAIR.md).
