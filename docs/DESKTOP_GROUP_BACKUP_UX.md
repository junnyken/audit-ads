# Rà UX Desktop Groups và sao lưu

Phạm vi: `GroupsTab.tsx` → `GroupsEditor.tsx` → `BackupSettings.tsx`, tuần tự theo ui-ux-pro-max (accessibility, keyboard, forms, feedback). Giữ API/typed command/C#, cấu trúc màn hình, palette, font và thư viện. Các câu tiếng Việt dưới đây là đề xuất triển khai theo cách dùng từ trong `DESKTOP_P1_GROUPS_RESULT.md` và `DESKTOP_BACKUP_SPLIT.md`, **chưa có xác nhận BA**.

## Kết quả rà và sửa

- Groups: thay hai `window.confirm` bằng Dialog Radix hiện có, tên/mô tả truy cập được, Hủy nhận focus đầu tiên. Escape/Hủy không ghi; Tab/Shift+Tab giữ focus trong dialog. Hủy trả focus về nút mở. Sau xác nhận, đợi yêu cầu kết thúc rồi trả focus về nút mở nếu còn dùng được, nếu không về Tải Groups Cloud.
- Metadata: giữ label bao control; kiểm tra required/pattern và khoảng trắng, báo `role=alert`, đưa focus tới ô sai đầu tiên. Không xóa input khi validation hay ghi thất bại.
- Nội quy: sinh mã UUID ngay khi thêm; phát hiện mã trùng, dòng trống/dài hơn 120 ký tự và tổng cụm từ + ngoại lệ quá 20. Giữ nội dung để sửa. Khóa đồng bộ chống submit lặp; không tự gửi lại sau lỗi.
- Conflict 409: giữ biểu mẫu và input, khóa ghi. Người dùng chủ động tải lại để bỏ bản đang sửa và lấy phiên bản Cloud mới; không tự hợp nhất dữ liệu.
- Backup: tên switch lấy từ label hiển thị; pending/status, lỗi gửi đồng bộ/bất đồng bộ, cảnh báo sau 15 giây chưa có readback. Chỉ báo “Đã lưu cấu hình sao lưu.” khi revision/giá trị host đọc lại khớp. Readback không khớp giữ lựa chọn để sửa/lưu lại; thiếu readback vẫn khóa gửi, cần tải lại Cài đặt. Không chạy backup khi lưu cấu hình.
- Không lưu/log raw draft vào storage; channel Groups transient giữ nguyên. Không thay Automation.

## Tương phản tính từ CSS

Nguồn: `desktop/DesktopUi/src/index.css`, công thức WCAG sRGB: đổi HSL → RGB → tuyến tính hóa từng kênh → luminance `0.2126R + 0.7152G + 0.0722B`; tỷ lệ `(Lmax + .05)/(Lmin + .05)`. Đây là phép tính CSS thuần, không phải đo pixel hay kiểm tra browser.

| Cặp token fg / bg | Light | Obsidian | Emerald |
| --- | ---: | ---: | ---: |
| foreground / background | 16.81 | 18.33 | 18.92 |
| muted-foreground / background | 5.34 | 7.27 | 8.31 |
| primary-foreground / primary | 4.94 | **3.68** | **2.59** |
| foreground / accent (outline hover) | 15.27 | 14.89 | 12.91 |
| destructive / background (Groups error) | 4.52 | **4.10** | **3.38** |
| ring / background | 4.87 | 5.35 | 10.07 |

Chữ thường cần 4.5:1; các số in đậm chưa đạt trong palette gốc. Bản sửa phạm vi Group/Backup ngày 2026-12-04 thêm `.group-backup-contrast`, bao gồm dialog portal, ghi đè primary/hover/error/border/focus tại đây; không sửa palette toàn ứng dụng. Giá trị và giới hạn kiểm chứng mới ở `DESKTOP_FINAL_SCOPE_2026-12-04.md`. Hover trong phạm vi này dùng nền đục thay alpha 90%. Ring vẫn cần đánh giá hình học/bề dày và các bề mặt liền kề thực tế; tỷ lệ CSS không đủ chứng nhận focus indicator. Disabled opacity 50%, control native, overlay, forced-colors và compositing chưa được chứng nhận bằng bảng này.

## Kiểm chứng và phần còn lại

Baseline: 22/22 test đạt trước sửa. Test bổ sung dùng Dialog thật (không stub confirm), sự kiện Tab/Shift+Tab tại biên focus, Escape, Hủy, xác nhận, số request, lỗi/input giữ lại, reload 409, validation/mã trùng, pending/readback/lỗi backup. JSDOM không mô phỏng toàn bộ tab traversal hay native Space activation.

Cần main rebuild Windows và kiểm tra WebView: Tab xuyên các control, Enter/Space, dialog focus sau xác nhận và lỗi, screen reader, DPI/zoom, forced-colors, focus ring, resize/overflow, readback host thật, lưu cấu hình qua lần mở app sau. Không claim đã kiểm tra Windows, persistence, scheduled backup, export/restore, browser hay axe.

Kết quả chạy: 27/27 test (3 file, thêm 5 test), typecheck đạt. `npm test` trực tiếp tại worktree lỗi hai bản React trong dependency cache (`Invalid hook call`); không sửa config automation hay mock Dialog. Đã copy nguyên `src`, `package.json`, `vitest.config.ts` và type Groups sang `/tmp/adsops-ux-check`, dùng nguyên cache `node_modules` thống nhất có sẵn; `npm --prefix /tmp/adsops-ux-check/desktop/DesktopUi test -- --no-cache` đạt exit 0. Tắt cache để không ghi `.vite` vào thư mục dependency ngoài workspace. Main cần chạy lại trên môi trường dependency sạch khi rebuild Windows.

Vite chạy trực tiếp bằng `npx vite build --outDir /tmp/adsops-group-backup-ux-vite-final`, không chạy script pack hoặc ghi đè artifact Desktop. Có cảnh báo chunk JS >500 kB hiện có. `git diff --check` đạt. Không install, network provider/DB, commit/push/deploy; giữ nguyên thay đổi `.vibe` và `obj` có trước phiên.
