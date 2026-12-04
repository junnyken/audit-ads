# Desktop WorkInbox

<!-- ĐỀ XUẤT WORDING TIẾNG VIỆT: BA rà soát khi cần; không đổi quy tắc nghiệp vụ. -->

WorkInbox là tab đầu mặc định trong HealthTokensTab. Các tab cũ giữ nguyên.
Chỉ đọc accountHealthRows, readinessRows, groupedAlerts từ state hiện có.
Không gọi bridge/native, sync, Meta, Ads Manager hay tính lại khi mở, lọc hoặc xem chi tiết.

- Health/readiness dùng khóa nguồn + adAccountId; cùng tài khoản vẫn là hai dòng nguồn.
- Alerts dùng key nhóm thực. count giữ nguyên trong inspector, không cộng thành tài khoản hay việc duy nhất. accountNames/alertIds không tạo ánh xạ ID tài khoản.
- Mặc định tất cả dòng. Lọc chính xác healthStatus/readinessStatus/severity gốc, giữ cả giá trị lạ/rỗng. Không suy diễn severity hay coi Unknown/NotReady là thành công.
- Tìm trong dữ liệu gốc của nguồn đang chọn; đổi nguồn giữ từ khóa, đặt lại trạng thái. Bộ đếm là số dòng/nhóm khớp trên tổng nguồn, không cộng ba nguồn.
- Ngoại tuyến hiện offlineSnapshotAt; trực tuyến hiện lastSyncedAt với nhãn lần đồng bộ. Rỗng là “Chưa rõ”. DTO không cung cấp thời điểm quan sát từng dòng.
- Dialog hỗ trợ Escape, giữ focus và trả focus về nút mở. Bảng có vùng cuộn nhận focus.
- Không tìm thấy dòng khớp bộ lọc không có nghĩa hệ thống không có vấn đề.

Kế thừa tokens/components theo ui-ux-pro-max; không thêm palette/font/chart/thư viện.
Đúng bốn file; không đổi sidebar, C# API, state/schema hay Groups/Backup đang làm song song.

Kiểm chứng: npm test; npm run typecheck; npx vite build --outDir /tmp/adsops-work-inbox-vite (không pack).
Test component thật: nguồn trùng tài khoản, nhóm/count, trạng thái lạ, lọc/rỗng, timestamps, inspector/focus; spy bridge/host phải bằng không.

Ghi nhận môi trường: node_modules tại worktree trộn React cục bộ với dependency symlink sang /home/coder/adsops-desktop-build-LK9Dns, gây Invalid hook call khi chạy trực tiếp. Kiểm thử cùng source được sao chép sang /tmp/adsops-work-inbox-check, dùng nguyên bộ dependency sẵn có (không cài), chạy npm test -- --no-cache để tránh cache vào đích symlink. Typecheck và Vite build chạy tại worktree gốc. Chưa kiểm chứng thị giác bằng trình duyệt/native desktop.
