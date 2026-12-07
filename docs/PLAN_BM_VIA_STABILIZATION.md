# MINI-SPEC BM-VIA-STABILIZATION — Ổn định danh sách BM/VIA và đồng bộ

Author: Nguyễn Thiên Triều (`trieunt`, `trieunt@matbao.com`), lấy từ ENV. Ngày: **2026-12-07**, đối chiếu đồng hồ hệ thống Asia/Ho_Chi_Minh.
Trạng thái: **PLAN ONLY — chưa triển khai, chưa chạy test, chưa chứng nhận runtime**.

## Context

- Khung: `MINI_SPEC_PLAYBOOK.md` v2 §9, guardrails §13; đọc `CLAUDE.md`, các đoạn liên quan trong `FEATURES.md`, `ARCH.md`, `API.md`, `TEST_LOG.md`.
- HEAD thực tế: `7431f55a30af089150a8f1aa8dfd5885b4ece372`, khớp HEAD yêu cầu `7431f55`.
- Mục tiêu do owner giao: lập kế hoạch khắc phục các vấn đề BM/VIA đã xác nhận; không suy quyền triển khai từ việc duyệt plan.
- Working tree đã dirty: `.vibe/last-vibesec.json`, backend `extension.py`, `ip_shield.py`, `ExtensionProvisioner.cs`, extension service-worker, các file `obj/`; cùng test/artifact/doc untracked của extension và desktop `bin/obj`. Giữ nguyên toàn bộ, không clean/reset/stage/commit.
- Lượt này chỉ tạo file kế hoạch này; không app code, test execution, network, DB, provider, production, push, deploy hay worker lồng nhau.

## Goal

Danh sách BM/VIA/TKQC phản ánh đúng định danh và phạm vi truy cập; đồng bộ không mất hàng hoặc báo thành công giả; import/create không tự phục hồi hay đổi định danh lịch sử đã archive.

## Constraints (Guardrails)

1. Reuse-first; giữ membership authorization phía server, exact identity và cách canonicalize hiện có; không ghép theo tên.
2. Thiếu bằng chứng → `unknown`/`not_ready`; health, readiness, alerts độc lập, không điểm rủi ro số, không automation/provider write mới.
3. Không hard-delete; mutation hợp lệ và audit redacted cùng transaction; không log token, response provider hay secret.
4. Không thay credential, scope, auth/CORS hay luồng restore để né lỗi; 401/403 phải giữ ý nghĩa xác thực/phân quyền.
5. Không migration mặc định, không bulk repair/rewire mapping lịch sử; nếu audit sau này chứng minh cần schema/data repair thì tách gate và plan riêng.
6. Không Chromium/Playwright/Selenium theo luật repo. CI dùng test thuần, fake transport và PostgreSQL cô lập sẵn có; không dựng thêm beta.
7. Khi được giao implementation sau này, tạo `docs/AUDIT_BEFORE_BUILD_BM_VIA_STABILIZATION.md` trước code, ghi quyết định owner; lượt này không tạo thêm file đó.

## Scope

A. **Domain model:** bảo toàn ID, `archived_at`, quan hệ và lịch sử; chỉ bổ sung metadata trạng thái fetch/cache phía desktop khi cần.
B. **Services/engine:** phân trang ba registry desktop; commit snapshot nguyên vẹn; guard archived trong import/reference uniqueness.
C. **API contract:** reuse list envelope, lỗi 409, archive/restore sẵn có; thêm tham số phân trang client và metadata bridge, không endpoint restore mới.
D. **UI surfaces:** web Accounts nhóm BM/VIA; desktop thông báo sync, freshness và số liệu health/readiness/alerts liên quan. Không đổi semantics nhóm Client, bộ lọc hay navigation.
E. **Tests:** regression định danh, phân trang/cancellation/context, optional failure, PostgreSQL archive/audit và bridge/UI contracts; Windows candidate riêng.

## Audit Before Build

Đã đọc có giới hạn 9 file source: `Accounts.tsx`, `AdsOpsApiClient.cs`, `MainWindow.cs`, `ModelsAndConfig.cs`, `MainWindow.WebShell.cs`, Desktop UI `types.ts`, `views/PagesBmTab.tsx`, hai service Python dưới đây; đọc trích đoạn docs/CI, không chạy chúng.

| Phân loại | Bằng chứng source đã xác nhận | Giới hạn kết luận |
|---|---|---|
| frontend_UX | `frontend/src/pages/Accounts.tsx:704`: `groupedRows` dùng BM name, VIA label; một account có thể có nhiều identity | Tên trùng có thể nhập nhóm; chưa đo dữ liệu thật |
| API | `desktop/AdsOpsDesktop/AdsOpsApiClient.cs:268`, `:280`, `:283`: ba list cố định page 1, size 200 | Chưa biết số hàng runtime |
| data_model | `desktop/AdsOpsDesktop/ModelsAndConfig.cs:1156`, `:1182`, `:1248`: DTO ba list chỉ có Items/Total; `API.md:36` có page/page_size/total/total_pages | Phải bổ sung deserialize metadata trước complete pagination |
| state_machine | `desktop/AdsOpsDesktop/MainWindow.cs:1580`, `:1626`: optional fetch trả fallback; `:1683`, `:1690`: dùng Items và lưu snapshot; `:1705`: xóa banner rồi log xong | Lỗi nguồn tùy chọn có thể thành số 0; chưa chứng minh runtime healthy |
| security | `desktop/AdsOpsDesktop/ModelsAndConfig.cs:3729`, `:3759`: cache có UserEmail, load kiểm email; `MainWindow.cs:1605` có chụp identity trước sync | Cần ràng buộc backend/user/workspace, kiểm lại sau pages; không khẳng định mọi đường auth đều lỗi |
| state_machine | `backend/app/services/meta_discovery.py:558`, `:580`: `_registry_business_manager` tự bỏ archived_at; callers `import_ad_account:485`, `confirm_business_user_link:1031` | Guard phải bao phủ cả hai caller, không chỉ nút import |
| data_model | `backend/app/services/references.py:74`, `:93`: `_assert_unique` đổi field của archived row thành null hoặc suffix; create/update gọi helper | Shared CRUD có blast radius ngoài BM/VIA; chưa kết luận mọi chỉnh sửa định danh hợp lệ đều phải cấm |
| testing/deployment | `.github/workflows/ci.yml:25` có PostgreSQL; `desktop-windows.yml:48` trở đi có UI/C# contracts và candidate ZIP/hash | Chưa chạy CI; TEST_LOG lịch sử không chứng nhận HEAD/runtime hiện tại |

Runtime chưa biết: inventory thật, dữ liệu đã bị rewrite trước đây, cache trên máy user, trạng thái quyền/credential Meta, binary Windows đang dùng và revision production. Không dùng số liệu cũ trong CLAUDE làm bằng chứng hiện tại.

## Design Choice

**Chọn sửa tại các luồng hiện có:** key theo ID, tải đủ registry trước atomic swap, kết quả fetch có trạng thái/freshness theo nguồn, archived collision trả conflict/skip rõ ràng. Không thêm engine đồng bộ hay identity registry song song.

- Group key tách khỏi display title; một tài khoản có thể xuất hiện ở nhiều VIA khác ID, nhưng chỉ một lần trong mỗi nhóm ID. Các identity trùng label vẫn là nhóm riêng.
- Core registry snapshot chỉ thay khi cả ba danh sách đầy đủ và context còn đúng; optional sources cập nhật độc lập, lỗi phải nhìn thấy. “Atomic” ở client không có nghĩa DB snapshot isolation giữa các request.
- Archive là quyết định bền vững. Import không restore; create collision không sửa bản ghi lịch sử. Restore là hành động riêng qua contract hiện có và quyền hiện có.

## Phases và thứ tự patch

### P0 — Baseline và contracts trước build (độ phức tạp nhỏ)

- Ghi audit artifact nêu trên, chụp dirty manifest và HEAD; đọc test hiện có, router/spec uniqueness, sorting, auth/me workspace fields, các caller import tự động trước sửa.
- Đối chiếu DTO API với `API.md` và CI; xác định UI nào thực sự dùng health/readiness/alerts từ bridge, không đoán BM tab chứa mọi KPI.
- Baseline chỉ được ghi PASS khi đã chạy trong implementation được giao sau này; failure có sẵn ghi riêng. Không chứng nhận runtime từ baseline.

### P1 — Web grouping theo ID (nhỏ, độc lập backend/desktop)

- Sửa `frontend/src/pages/Accounts.tsx` block `groupedRows` và render group khoảng dòng 1255; tách helper thuần nếu cần test.
- BM key dùng `business_manager_id`; VIA key dùng từng `facebook_identities[].id`, fallback `personal_account_reference_id`; xác minh tên field qua type ở P0.
- Có ID thì cùng ID dùng chung nhóm bất kể label; label chỉ hiển thị, thêm định danh ngắn khi cần phân biệt tên trùng.
- Không ID: key unresolved theo `account.id` + loại + chỉ số identity, không dùng tên hay chuỗi rỗng chung; “chưa liên kết” không trở thành một identity được suy đoán.
- Dedupe membership theo `(groupId, account.id)`; giữ nhiều VIA thật khác ID. Không đổi nhóm Client hay filter backend.
- Ghi rõ nhóm áp dụng **trang hiện tại**, không trình bày count như tổng mọi trang. Options BM/VIA hiện page_size 200 (`Accounts.tsx:144–151`) là giới hạn riêng: ghi follow-up, không âm thầm mở scope thành tải mọi dropdown.

### P2 — Complete pagination và snapshot đúng scope (vừa, trước P3)

- `AdsOpsApiClient.cs`: thêm page/pageSize/ct vào `ListPersonalAccountsAsync`, `ListBusinessManagersAsync`, `ListAdAccountsAsync`; reuse transport/auth hiện có, cập nhật caller tương thích.
- `ModelsAndConfig.cs`: bổ sung Page/PageSize/TotalPages theo JSON envelope cho ba DTO; cache payload bổ sung canonical backend origin, authenticated user ID, workspace ID, schema version và saved-at.
- Thêm helper thuần `desktop/AdsOpsDesktop/RegistryPagination.cs` (dự kiến): tải tuần tự mỗi collection, giới hạn concurrency hiện có giữa collection; sort ổn định theo contract server đã xác nhận ở P0.
- Chốt cap 100 trang/collection, timeout tổng theo cấu hình timeout hiện có; vượt cap báo incomplete rõ ràng, không truncate. Cancellation truyền xuyên mọi page và dừng không publish.
- Kiểm page echo/size/total/total_pages hợp lệ, tổng không đổi, tiến độ và terminal page; duplicate/missing IDs, lặp trang, thiếu hàng, empty sớm hoặc totals lệch → fail toàn collection. Không dedupe để che pagination lỗi.
- `MainWindow.cs::SyncCloudAsync`: stage đủ ba collection, kiểm context generation + backend/user/workspace/token trước/sau từng page và trước apply/save; đổi context thì hủy/discard response cũ.
- Swap core lists cùng nhau rồi mới lưu cache atomically bằng temp-file/replace. Lỗi trang sau giữ nguyên snapshot hoàn chỉnh cũ **chỉ cùng scope**, hiển thị stale + thời điểm; không ghi cache partial.
- Workspace/user/backend mới phải clear dữ liệu cũ ngay; lần sync đầu lỗi không hydrate foreign snapshot. Cache legacy thiếu scope bị từ chối, không suy workspace bằng email. Không persist JWT trong cache.
- Pagination hiện tại không bảo đảm snapshot server khi có mutation đồng thời: phát hiện inconsistency thì fail và cho retry hữu hạn, không tuyên bố completeness tuyệt đối dưới concurrency.

### P3 — Optional fetch trung thực và bridge/UI (vừa, cùng người làm P2)

- `MainWindow.cs::TryFetchGatedAsync`/`SyncCloudAsync`: thay fallback mù bằng helper thuần `FetchResult<T>` dự kiến trong `desktop/AdsOpsDesktop/CloudFetchResult.cs`: value nullable, outcome, attempted-at, last-success-at, lỗi an toàn và scope generation.
- Bổ sung metadata tương ứng trong `ModelsAndConfig.cs`, `MainWindow.WebShell.cs` và `desktop/DesktopUi/src/types.ts`; reuse vocabulary trạng thái hiện có, không tạo enum domain health mới.
- Track health summary/rows, readiness summary/board, alerts summary/list riêng; không suy summary 0 từ page 25/100/200 hay lấy số hàng làm tổng. Page bị giới hạn vẫn ghi phạm vi.
- Optional lỗi chỉ reuse last-good cùng scope, gắn stale/error; chưa từng có dữ liệu → unknown/unavailable. Một nhóm lỗi không xóa số liệu hợp lệ nhóm khác, không đổi health thành readiness.
- 401 → luồng auth hết hạn; 403 → không quyền; không nuốt thành network offline hay báo sync đầy đủ. Cancel/context switch không publish cả core lẫn optional response cũ.
- Sync banner/log phân biệt đầy đủ, core xong nhưng nguồn phụ lỗi, thất bại; timestamps của nguồn lỗi không nhảy thành last-success mới.
- Surface hiện hữu được P0 xác nhận nhận metadata; giữ token, component, navigation và focus/keyboard; đủ loading/empty/error/forbidden/partial/stale, không redesign, chart hay thêm thư viện.
- Wording i18n `[ĐỀ XUẤT — chờ duyệt]`: “Đã đồng bộ danh sách; chưa tải được dữ liệu sức khỏe. Thử lại.”; số chưa biết dùng “Chưa có dữ liệu”, không dùng 0 xanh. Rà checklist §9 của UI resource navigator, kế thừa ui-ux-pro-max.

### P4 — Archive và exact identity (vừa, độc lập P1–P3)

- `meta_discovery.py::_registry_business_manager`: kiểm archived trước metadata update/flush; không bỏ archived_at. Manual caller nhận existing 409 contract; auto-import caller skip có lý do trong SAVEPOINT hiện có, tiếp tục item khác, không tự restore.
- Audit cả `import_ad_account`, `confirm_business_user_link` và registry/auto-import caller ở P0; điều chỉnh caller thực tế khi cần để conflict không rollback cả batch ngoài ý muốn.
- `references.py::_assert_unique`: bỏ rewrite archived row; exact identity collision cùng workspace trả ConflictError/409 với field và lý do an toàn, giữ row/ID/metadata/history. Áp dụng create và update đi qua helper.
- Liệt kê từng resource/spec dùng shared helper trước sửa; test tác động generic CRUD. Không cấm blanket mọi sửa external ID hợp lệ; chỉ chặn collision và side effect lên archived record khác.
- Giữ canonicalization/case-sensitivity theo từng contract và DB constraint, không lower/act_ normalize chung mọi reference. Race uniqueness phải chuyển IntegrityError thành conflict trong transaction/SAVEPOINT đúng chỗ.
- Metadata enrichment BM active cũng phải có redacted audit cùng transaction nếu thực sự thay đổi; archived conflict không sinh audit thành công giả. Không sửa mapping cũ hay thêm restore endpoint; dùng restore đã có nếu owner chủ động chọn sau này.

Thứ tự tích hợp: P0 → các patch độc lập P1, P2, P4 → P3 sau P2 → regression và candidate. Khi implementation được giao, tối đa 2 người/worker đồng thời: một giữ desktop P2→P3, một làm P1 rồi P4; không cùng sửa file. Lượt plan này không tạo worker. Ước lượng tương đối, chưa chốt deadline/KPI.

## Test Plan (toàn bộ là planned)

- **Unit web:** duplicate BM/VIA names khác ID không nhập nhóm; cùng ID đổi label vẫn một nhóm; duplicate identity entry không nhân hàng; thiếu ID không gộp unknown; đa VIA đúng membership; filters và page counts giữ nghĩa.
- **Unit desktop:** fake HTTP cho 0/200/201/401 hàng, đủ mọi trang; page sau fail, duplicate ID/page, total drift, terminal sai, cap, timeout/cancel; không partial apply/save. “401 hàng” tách biệt HTTP 401.
- **Context/cache:** switch user/workspace/backend/token giữa pages/optional response; first sync context mới fail; legacy/foreign cache bị từ chối; cache same-scope giữ last-good + stale; atomic save lỗi vẫn giữ bản hoàn chỉnh trước.
- **Fetch/bridge/UI:** zero thật khác unknown; mỗi nguồn lỗi độc lập; counts health/readiness/alerts không trộn hoặc lấy từ page thiếu; timestamps không giả; 401/403 không offline success; keyboard/focus, theme/contrast, mobile 375/768/1280 qua review/manual được phép, không browser automation bị cấm.
- **PostgreSQL integration, sáu nhóm core:** (1) import/confirm-link gặp archived BM không restore/đổi metadata; (2) active exact identity reuse + enrichment audit; (3) create trùng archived BM/VIA giữ identifier/history và 409; (4) active duplicate/update collision và case/canonicalization theo contract; (5) workspace khác không collision/lộ row; (6) rollback/audit atomicity và concurrent uniqueness/savepoint, batch skip không mất item hợp lệ.
- Dùng fake provider, seeded fixtures trong PostgreSQL của CI hiện có (`ci.yml`), không provider live hoặc beta mới. Chọn test files hiện có sau P0; test bổ sung dự kiến `backend/tests/test_bm_via_stabilization.py`, desktop portable `desktop/tests/BmViaContracts/`, UI contracts trong `desktop/DesktopUi/src/test/`.
- **Regression:** giữ backend pytest, frontend typecheck/build, Desktop UI test/typecheck/build và các Windows Auth/Groups/BackupConfig/EmailRegistry/FollowInvite/NativeNavigation contracts hiện có; thêm pagination/fetch/cache contracts portable, không phụ thuộc WPF để test helper.
- **Actual artifact:** workflow Windows hiện có publish candidate từ source SHA mới; xác minh version thực từ build, manifest/source SHA, UI bundle hash khớp embedded payload, ZIP SHA256, contract logs. Không đoán version 5.1 hay coi binary cũ là bản sửa; smoke manual trên Windows đúng ZIP/context fixture, ghi expected/actual.
- **Live verification:** deferred; cần người vận hành xác nhận đúng staging/runtime/config và quyền riêng. Không thực thi mạng/CI/test trong lượt plan này.

## Success Criteria và acceptance matrix

| Outcome | Bằng chứng cần có | Trạng thái hiện tại |
|---|---|---|
| BM/VIA tên trùng không ghép nhầm, không nhân hàng | Unit/helper + UI fixture, filters/page labels | Planned |
| >200 rows đủ, lỗi trang không mất snapshot | Fake 200/201/401 + cap/inconsistency/cancel contracts | Planned |
| Không hiện cache của context khác | User/workspace/backend switch + first-failure contracts | Planned |
| Optional failure không thành zero/success giả | Fetch/bridge contracts + UI state review, independent counts | Planned |
| Archived identity/history giữ nguyên | Sáu nhóm PostgreSQL, before/after row và audit assertions | Planned |
| Candidate chứa đúng source/UI | Windows CI logs + manifest + bundle/ZIP hashes + manual result | Planned |

**Definition of Done code/CI:** audit artifact, patches, các checks liên quan thực sự pass; cập nhật FEATURES/ARCH/API/TEST_LOG và report. Failure/skip ghi nguyên nhân, không đổi test để che bug. Không có schema change thì migration verification ghi N/A có lý do; nếu cần migration mới, dừng tại gate riêng.
**Definition of Done runtime:** chứng minh candidate thực được dùng và đúng context trên môi trường đã được cho phép. CI green không đóng gate runtime, Meta credential, restore hay production.

## Rollback

- Patch độc lập để revert theo phạm vi; snapshot schema version fail-closed, không đọc lại cache foreign/legacy để “cứu” UI. Không rollback bằng khôi phục partial data.
- P4 không migration; code revert không phục hồi identifier đã bị rewrite trước đó. Không tự reverse mapping hay downgrade DB; data repair nếu cần là kế hoạch riêng có backup, đối chiếu và quyền rõ.
- Artifact rollback về ZIP trước đã lưu hash/source manifest, giữ audit/history và cache scope guard; candidate chưa ký không tự promote stable. Deployment/rollback thực tế do người có quyền thực hiện khi được giao riêng.

## Risks và deferred gates

- Tổng/page có thể đổi do registry đang cập nhật; fail rõ và retry hữu hạn an toàn hơn báo đủ giả. Cap phải công khai, vượt cap là blocked/incomplete.
- Shared ReferenceService ảnh hưởng bảy resource; cần regression contract từng spec trước merge. Dữ liệu lịch sử đã rewrite vẫn chưa biết, không thể sửa bằng code guard mới.
- Scope auth/me và stable sort cần P0 xác nhận; thiếu field/contract phải báo gap trước implementation, không tự tạo workspace bằng email.
- Health list/readiness board/dropdown options vẫn có giới hạn riêng ngoài ba registry; hiển thị phạm vi, không tuyên bố toàn bộ hệ thống đã complete pagination.
- Meta credential/authority, user-requested restore, production diagnosis/repair/deploy, Follow và extension remediation là ngoài scope. Giữ nguyên dirty extension/backend/Provisioner/obj/.vibe, không nhập chúng vào patch.
- Security/OS sandbox và các gate vận hành giữ nguyên; plan không cấp quyền test ngoài sandbox, migration, bulk repair, provider call hay stable promotion.

## Report khi implementation được giao và hoàn tất

Theo Playbook §7: Summary; Audit Before Build; Design Choice; Changed Files; New API/DB/State; Tests (lệnh, môi trường, expected/actual, pass/fail/skip thật); Live Verification; Remaining Limits/Follow-ups. Đính source SHA, CI run/artifact manifest, ZIP/bundle hash và rollback reference; tách code/CI done khỏi runtime pending. Không ghi xanh acceptance matrix trước khi có bằng chứng.
