# Pending invites và URL Group — thay đổi trình bày

[ĐỀ XUẤT — chờ duyệt]: toàn bộ wording mới cần BA rà soát; Groups có đủ VI/EN.

## Phạm vi và bằng chứng nguồn

- `desktop/AdsOpsDesktop/MainWindow.cs`: `GetPagePendingInviteCount` đọc map theo ID nội bộ rồi external ID; không tìm thấy trả null. `SetPagePendingInviteCount` lưu số nguyên, không lưu thời điểm quan sát.
- `desktop/AdsOpsDesktop/ModelsAndConfig.cs`: `PagePendingInviteCounts` là map số nguyên; không có timestamp đi kèm. Không lấy thời điểm lịch chạy làm thời điểm quan sát.
- `desktop/AdsOpsDesktop/MainWindow.WebShell.cs`: DTO đã nhận trực tiếp số nullable; `desktop/DesktopUi/src/types.ts` đã nhận `number | null`. Giữ nguyên bridge/DTO vì không có timestamp thật để truyền.
- `desktop/DesktopUi/src/views/PagesBmTab.tsx`: trước đây chỉ số dương được hiển thị, còn 0/null nhường chỗ cho số bài. Nay dòng lời mời luôn hiện riêng với số bài: chưa rõ / 0 / số dương, màu trung tính, nhắc thời điểm chưa rõ và dữ liệu có thể cũ.
- `backend/app/schemas/group_registry.py`: Create yêu cầu chính xác `https://www.facebook.com/groups/{external_group_id}/`, ID 1–40 chữ số, không bắt đầu bằng 0. Alias `/vibe.coding.chua/` không khớp ID `987326217575784` theo contract này; đây là bằng chứng validation nguồn, không khẳng định nguyên nhân runtime của ảnh chụp.

## Hành vi form

Đổi ID mới tự điền URL khi trống hoặc còn giá trị tự điền. Gõ URL thủ công chấm dứt quyền tự thay URL, kể cả khi URL đó trùng canonical cũ. Alias/URL sai ID được giữ nguyên và giải thích inline; submit chặn trước POST, focus trường không hợp lệ đầu tiên. Không fetch URL/redirect để suy ra danh tính.

Create trả 422 giữ form, báo lỗi cụ thể và cho sửa/gửi lại. Các lỗi khác vẫn khóa đến tải lại; edit/409 vẫn đọc lại version và dùng If-Match hiện có. Không thay đổi các metadata unknown, không thêm luật own_admin/member, không tự duyệt rules.

Không sửa bộ đếm backend, executor, selector, timing, lịch chạy hoặc gửi lời mời. Không thêm scan, provider call, tự refresh hay tác vụ nền; không suy số đủ điều kiện từ follower/react. Không tạo timestamp hoặc cam kết số hiện tại.

## Kiểm chứng và giới hạn

Tests đã viết, CHƯA CHẠY: `desktop/DesktopUi/src/test/desktop.pendingInviteObservation.test.tsx` (null/0/dương; render thuần, không command); `frontend/src/test/groups.test.tsx` (canonical, quyền tự điền, alias chặn POST/focus/sửa lại, 422 retry và 409 reload/version). Test parity VI/EN hiện có ở `frontend/src/test/groups-i18n.test.ts` bao phủ các key mới.

Chỉ kiểm tra diff tĩnh; không chạy npm/pytest/build vì chưa được cung cấp OS sandbox với toolchain read-only, empty env, không network, giới hạn tài nguyên và chỉ ghi scratch. Main/CI cần chạy các test này sau trong môi trường phù hợp. Không có bằng chứng runtime về độ mới hoặc số lời mời thực tế.
