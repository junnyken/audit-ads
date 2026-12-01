# G1 — Group registry & approved-rule draft checks

- ID: G1; Name: Quản lý Group thủ công và kiểm tra bản nháp theo nội quy.
- Parent phase: AdsOps operational registry; additive capability, tách Page follower invite.
- Author: Nguyễn Thiên Triều (`CODER_USER=trieunt`); Date: 2026-11-30.
- Status: implementation-ready proposal; task này chỉ viết kế hoạch, chưa build/test sản phẩm.
- Baseline: `ebd2e20`; giữ nguyên tất cả dirty/untracked Fanpage, API/ARCH/FEATURES/TEST_LOG và security evidence.

## Context
- Governing: `CLAUDE.md`, `MINI_SPEC_PLAYBOOK.md` (v2).
- Audit giới hạn đúng 10 file repo: hai file trên; `backend/app/api/deps.py`;
  `backend/app/api/v1/routers/email_registry.py`; `backend/app/models/email_registry.py`;
  `backend/app/services/email_registry.py`; `backend/app/services/audit.py`;
  `backend/alembic/versions/0028_email_registry_reminders.py`;
  `frontend/src/i18n/emailRegistry.ts`; `backend/tests/test_p1_email_registry_standalone.py`.
- Chưa đọc các dirty docs để tránh mở rộng audit. Trước code, đọc FEATURES/ARCH/API/TEST_LOG theo CLAUDE,
  ghi `docs/AUDIT_BEFORE_BUILD_G1.md`, xác nhận integration points và diff mới; không ghi đè công việc đang có.
- File listing thấy `preflight_copy_rules.py`, `ai_policy_studio.py`, `policyScanner.ts`;
  chưa audit nội dung nên chưa khẳng định engine nào phù hợp hoặc toàn repo chưa có Group.
- Group do mình quản trị và Group khác đã tham gia đều nằm trong G1; quyền trên Facebook chỉ là tự khai.

## Goal
Operator quản lý cả hai loại Group và biết bản nháp vi phạm nội quy đã được duyệt nào, kèm giới hạn kiểm tra rõ ràng.

## Constraints / guardrails
1. Additive-first; không đổi enum, engine, Page/Fanpage hay Meta connection hiện hành.
2. Chỉ metadata và manual attestation; không fake Group provider, không dùng Meta reader làm bằng chứng Group.
3. Không đăng bài/tự tham gia/tự mời; không browser click, session/cookie, fingerprint hay rotation.
4. Archive với `archived_at`, không DELETE; mọi mutation có audit redacted cùng transaction, fail thì rollback cả hai.
5. Workspace từ authenticated context; RBAC và liên kết được kiểm tra server-side từng request.
6. Không secret, nội dung thành viên, roster hay bản sao dữ liệu cá nhân; draft chỉ trong bộ nhớ, không lưu/log/audit text.
7. Thiếu xác nhận/nội quy đã duyệt → unknown/not_checked có lý do, không thành pass hoặc bảo đảm Facebook duyệt.
8. Migration chỉ là file local ở bước build; main thực hiện migration thật sau backup gate; không tự downgrade DB.
9. Task hiện tại không code, commit/push, live DB, network/provider call, stack hay worker.

## Scope
### A. Domain model
- `GroupRegistryEntry`: UUID, workspace_id, external_group_id (chuỗi số exact, không fuzzy),
  canonical_url, display_name (1–160), ownership_type=`own_admin|other_joined|unknown`, version>0,
  responsible_member_id nullable, created/updated actor+time, archived_at/by.
- `GroupMembershipEvidence`: group_id, workspace_id, role=`owner|admin|moderator|member|unknown`,
  membership=`joined|not_joined|unknown`, source=`manual_attestation`, observed_at, recorded_at/by.
  Append-only evidence snapshots; registry trỏ current evidence, không coi ghi nhận cũ là xác minh hiện tại.
- Loại own_admin chỉ được ghi khi explicit attestation joined + owner/admin; other_joined cần joined,
  role moderator/member. Chưa đủ thì unknown. Đổi role/membership phải cập nhật phân loại trong cùng tx.
- observed_at có timezone, không tương lai; recorded_at/by do server đặt; nguồn manual không chứa URL/token tự do.
- UNIQUE(workspace_id, external_group_id), kể cả archived; composite FK workspace+group/member/ruleset;
  FK RESTRICT; không cascade delete. Không liên kết Page/BM/Meta reader/email trong slice này.
- URL chỉ `https://www.facebook.com/groups/<external_group_id>/`; nhận URL tương đương có numeric id
  rồi canonicalize; reject userinfo/query/fragment/port, alias/redirect/encoded path và ID không khớp.
  Không resolve/fetch link. ID/link không chứng minh ownership; cùng Group được ghi độc lập ở hai workspace.
- `GroupRuleSet`: UUID, workspace_id, group_id, revision, schema_version=1, state=draft|approved,
  rules_json (<=100 rules, <=64 KiB), content_hash, version, created/edited_by+time, approved_by/at.
  Revision unique per group; approved immutable, sửa tạo revision draft mới; active_approved_ruleset_id trên Group.
- Rule schema: id, label<=160, mode=whole_word|substring, terms (1–20, mỗi term 1–120),
  severity=block|warn; exceptions có terms+mode và context; context là section=body,
  require_any/require_all/forbid_any và window=same_sentence. Không arbitrary regex/code/AI prompt.

### B. Service / engine
- `GroupRegistryService`: create/list/detail/update/attest/archive/history; lock order như P1:
  workspace → users UUID order → seats UUID order → device → group → ruleset; revalidate seat/session/license.
- RBAC đề xuất dùng role hiện có, không tạo WorkspaceRole.writer: OWNER/ADMIN xem mọi Group,
  tạo/gán/archive/attest; BUYER là writer chỉ xem Group được gán, sửa label và tạo/sửa rules draft, chạy check.
  VIEWER/AUDITOR deny ở slice đầu như email registry; history tuân cùng scope, không lộ row foreign.
- Chỉ workspace OWNER approve/activate rules, kể cả other_joined; đây là duyệt nội bộ, không quyền Facebook.
  Writer không approve; OWNER cũng không tự approve revision mình đã tạo hoặc sửa.
  Thiếu người soạn độc lập → giữ draft, không bypass. Phải có manual evidence và active Group trước approve.
- `GroupRulesService`: create_revision/update_draft/approve; approval atomically lock group+revision,
  kiểm tra If-Match cho cả group và revision, hash/version, role hiện thời, editor != approver;
  approval đổi active pointer, giữ mọi revision trước, tăng group version; race chỉ một winner.
- `GroupDraftCheckService.check`: đọc cùng snapshot group/evidence/active approved revision;
  draft<=20,000 codepoints; normalize NFKC + casefold + whitespace collapse, giữ dấu tiếng Việt.
  Reject control/bidi/zero-width để không âm thầm bỏ ký tự; giới hạn input/terms trước evaluate.
- Whole-word: ranh giới Unicode category Letter/Mark/Number hoặc underscore; phrase cần ranh giới hai đầu,
  khoảng trắng normalize; substring phải chọn explicit. Tách sentence bằng `. ! ?` và newline trước normalize.
- Context require_any/all/forbid_any áp cùng sentence chứa match; thiếu context thì rule không kích hoạt.
  Exception phải cùng sentence và context của match, chỉ suppress rule đó; rule block khác vẫn thắng.
  Duyệt rule theo id ổn định; trả rule_id, severity, match_count, exception_count, normalized offsets;
  không echo snippets/text. Không suy semantic intent, sarcasm, ảnh/video, nội dung URL hoặc phân loại AI.
- Result: `violations|warnings|no_matches|not_checked`; block > warn > no_matches;
  thiếu approved rules → not_checked/no_approved_rules; thiếu evidence → not_checked/unconfirmed_membership;
  archived → not_checked/archived; lỗi engine → error, không no_matches. Không dùng score/safe/approved_to_post.
- Tái dùng AuditLogService, StrictPayload, Page/domain errors và RBAC/session/license patterns;
  chỉ tái dùng matcher hiện có nếu audit chứng minh đủ Unicode/context semantics; không fork orchestration engine.

### C. API contract
- Router `/api/v1/groups`; dashboard-only context, no-store cả success/error; DTO allowlist.
- GET collection: Page, page_size<=100, ownership_type, archived=exclude|only|all; unknown query →422.
- POST collection →201 Detail; GET `/{id}` →Detail; PATCH `/{id}` →Detail; POST `/{id}/archive` →Detail.
- POST `/{id}/attest` →201 evidence+Detail; GET `/{id}/history` →Page metadata redacted.
- GET/POST `/{id}/rules` →Page/201 revision; PATCH `/{id}/rules/{revision_id}` chỉ draft.
- POST `/{id}/rules/{revision_id}/approve`: body group_version, header If-Match revision version;
  response revision + group_version + active revision; không nhận actor/workspace/approval flags.
- POST `/{id}/draft-check`: body text + expected_group_version + expected_rules_revision nullable;
  response result, reason_codes, evidence timestamp, revision/hash, matcher_version và matches metadata.
  Không có persistence draft/check result; nếu ghi audit check chỉ ids/revision/counts/result, cùng tx.
- Detail chứa version/evidence/active_rules summary; ETag quoted positive version. Existing-row writes cần If-Match;
  missing →428, malformed →422, stale/duplicate/archived mutation →409; unauthorized →403,
  missing/foreign/unassigned resource →404; validation →422; unavailable/audit failure →503 sanitized.
- Crossscope member/evidence/revision phải thuộc đúng workspace+Group và active/eligible;
  cấm gán actor tùy ý, owner tự nâng quyền, client-supplied approved state hoặc current pointer.

### D. UI surfaces
- Trước final UI: local clickable mockup `docs/mockups/groups/` với shell `index.html`, app.js,
  từng file nhỏ `screens/registry.html`, `detail.html`, `rules.html`, `draft-check.html`, `states.html`.
- Hai filter/tab own_admin và other_joined dùng chung registry, không lẫn Page invitation.
  Click create→review→save, edit→conflict→reload, archive→confirm, draft→owner approval và check→rule evidence.
- Kế thừa token shell hiện có (audit trước), tham khảo `docs/mockups/p1-email/design-system.css`,
  ghi DESIGN-ARCH rationale; không palette mới. Đủ loading/empty/error/denied/partial/stale/archived.
- Empty có CTA theo quyền; denied không render dữ liệu; lỗi giữ form nhưng không báo đã lưu;
  unknown/no approved rules có neutral badge, CTA ghi nhận/soạn rules, không success styling.
- `frontend/src/i18n/groups.ts`: VI/EN key parity, marker `WORDING PROPOSAL — awaiting BA review`,
  notice “ĐỀ XUẤT — chờ BA duyệt câu chữ”; mọi strings và accessibility labels qua i18n.
- Mockup task sau chỉ local, không publish/server/agy/network trong bước này; tài liệu ghi chưa có live URL.

### E. Tests
- Backend isolated unit + HTTP/DB integration, migration parity, RBAC and audit regression; frontend Vitest UI.
- Không thay fixture dùng chung, không destructive fixture/seed trên shared DB; live verification hiện không chạy.

## Audit Before Build
- Confirmed reusable: P1 optimistic ETag, assigned BUYER scope, ordered seat/session revalidation,
  immutable redacted audit cùng session, no-store errors, standalone SQLite StaticPool fixture.
- vocabulary/data_model: email entity mô tả contact, không thể dùng làm Group identity hay membership.
- state_machine/API: cần Group-specific approved revision pointer và check contract, không giả provider status.
- security/frontend_UX: Group role tự khai phải tách workspace role; chưa có bằng chứng UI Groups trong 10 file đã đọc.
- observability/testing/deployment: không đo live, không chứng minh PG locking bằng SQLite; không đổi dispatcher.
- architecture gap về tái dùng matcher còn cần audit có giới hạn trước build; không tuyên bố toàn repo thiếu engine.

## Design Choice / first vertical slice
- Một registry riêng và versioned local rules, không adapter Meta. Slice đầu end-to-end bao gồm CẢ hai loại Group:
  owner tạo/gán+attest → assigned BUYER soạn rules → OWNER khác editor duyệt → BUYER check draft → owner archive.
- Chỉ text body, manual membership, one responsible member, không bulk/import/scheduler/notifications/AI/provider.
- File mới: `backend/app/{models,schemas,services}/groups.py`, `services/group_rules.py`,
  `services/group_draft_checks.py`, `api/v1/routers/groups.py`; functions theo block B.
- Wiring cần audit trước: `backend/app/main.py` (router), model registration tại DB metadata loader hiện hữu;
  `frontend/src/App.tsx`, `frontend/src/lib/api.ts`, `frontend/src/i18n/index.ts` (không sửa honestOperations).
- File UI mới: `components/GroupsRegistry.tsx`, `components/GroupDetail.tsx`, `components/GroupRules.tsx`,
  `components/GroupDraftCheck.tsx`, `lib/groups.ts`, `i18n/groups.ts`; mockup như D.
- Migration dự kiến `backend/alembic/versions/0029_group_registry_rules.py`; xác minh single head trước đặt down_revision,
  không mặc định head production là 0028. Add tables/indexes/FKs/checks, không sửa/xóa bảng cũ.

## Test Plan / run setup (lệnh dự kiến, chưa chạy)
- `backend/tests/test_groups_standalone.py`: copy pattern isolated own SQLite StaticPool, explicit tables,
  FastAPI router-only, override DB/context, rollback+dispose; bật foreign_keys=ON; không app lifespan/external DB.
- Unit `test_group_rules_standalone.py`: Vietnamese NFC/NFD, NFKC/casefold, whole-word vs substring,
  phrase spacing, punctuation/newline, exception/context isolation, overlapping matches, limits và zero-width rejection.
- Integration: hai workspace, own_admin/other_joined, role matrix/revocation, foreign member/revision,
  archive immutability, stale If-Match, duplicate external id, self-approval deny, immutable approved hash,
  missing rules/evidence not_checked, audit insert failure rollback, secret rejection and no raw draft leakage.
- `test_groups_migration_standalone.py`: disposable local SQLite file only, upgrade sạch+previous head,
  metadata parity/index/FK/checks; không downgrade destructive. PG race/FK behavior cần staging xác định sau.
- Commands tại backend: `.venv/bin/python -m pytest --noconftest tests/test_groups_standalone.py tests/test_group_rules_standalone.py tests/test_groups_migration_standalone.py`;
  `.venv/bin/ruff check app/models/groups.py app/schemas/groups.py app/services/groups.py app/services/group_rules.py app/services/group_draft_checks.py app/api/v1/routers/groups.py`.
- Frontend mới `src/test/groups.test.tsx`, `group-rules.test.tsx`, `groups-i18n.test.ts`:
  click flows, denied/empty/error/partial, both categories, no fake success, stale approval/check, VI/EN parity.
- Commands tại frontend: `npx vitest run src/test/groups.test.tsx src/test/group-rules.test.tsx src/test/groups-i18n.test.ts`;
  `npm run typecheck`; `npm run build`; `npx eslint .`; browser automation không thêm theo CLAUDE.
- Trước build audit dependency availability; không tự install/download. Các lệnh trên chỉ chạy sau implementation.

## Success Criteria
- Hai loại Group lưu/đọc được trong đúng scope, có manual provenance; archive giữ history, audit fail không mutation.
- Writer không self-promote/approve; OWNER không tự approve; approved revision immutable, concurrent stale denied.
- Cùng input+rules+matcher version trả cùng kết quả; unknown/no approved rules không bao giờ thành pass.
- Clickable mockup đủ state trước final UI; backend/UI tests có kết quả thật, không gọi provider hoặc shared DB.

## Workstyle, docs, risks / remaining limits
- Sau kế hoạch: audit-before-build → local clickable mockup → schema/service/API → UI → isolated tests/checks;
  docs cập nhật FEATURES/ARCH/API/TEST_LOG chỉ trong task implementation tiếp theo, bảo toàn dirty edits.
- Report theo Playbook: summary, audit, design, changed files, schema/API/state, test counts/results,
  live verification (not run nếu chưa làm), remaining limits; không gọi kế hoạch là implementation hoàn tất.
- Main action production only: xác minh đúng đích/head, backup+restore evidence, review SQL, apply migration,
  deploy immutable image và readback schema/health; không chạy trong task này, không hỏi duyệt lại mục tiêu đã giao.
- Rollback ứng dụng: ẩn Group nav/route và về image trước, giữ nguyên bảng/evidence/audit; không auto downgrade/drop.
- Giới hạn: xác nhận thủ công có thể sai/cũ; reviewer nội bộ không đại diện admin Group ngoài;
  deterministic matcher bỏ sót nghĩa ngữ cảnh, obfuscation, ảnh/video; no_matches chỉ “không khớp rules này”.
- Automatic Page follower invite đã được yêu cầu nhưng chưa có official documented API được xác minh trong task này;
  giữ riêng follow-up tra docs chính thức về permission/version/action. Không khẳng định tuyệt đối API không tồn tại,
  không triển khai click browser/session/cookie/rotation thay thế, không tuyên bố capability hoạt động.
