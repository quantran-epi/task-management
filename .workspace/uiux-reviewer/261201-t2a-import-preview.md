# UIUX REVIEW — ImportPreviewModal (`22352dd8`)

Rà trên cây sạch, `git archive c8497be8` (chứa `22352dd8`) → build `/tmp/qimp-dist`.
Chrome thật, đi đúng đường người dùng: TitleBar gear → tab **"Sao lưu & Dữ liệu"** →
card **"Nhập & Khôi phục dữ liệu"** → UploadDragger → `setInputFiles` 4 fixture.

Fixture (app marker thật `personal-task-planner`, schema hiện tại = **16**):

| case | nội dung |
|---|---|
| `newer` | `schemaVersion: 999` |
| `older` | `schemaVersion: 12`, không bảng legacy |
| `legacyTables` | `schemaVersion: 12` + `tables.projects` |
| `corrupt` | `schemaVersion: 16` + `tables.tasks = "not-an-array"` |

Kết quả đo (`imp-report.json`):

| case | Alert | Bảng lỗi | Nút "Xác nhận khôi phục" |
|---|---|---|---|
| `newer` | 1 warning: "Bản sao lưu đến từ phiên bản ứng dụng mới hơn" | **không** | disabled |
| `older` | 1 error: "Tệp sao lưu không hợp lệ" | có, 1 dòng | disabled |
| `legacyTables` | 1 error: "Tệp sao lưu không hợp lệ" | có, 1 dòng | disabled |
| `corrupt` | 1 error: "Tệp sao lưu không hợp lệ" | có, 1 dòng | disabled |

## Câu 1 — Alert có đủ để user hiểu "đừng import" không?

**Đủ, và tốt hơn trước.** Alert TOO_NEW nói rõ 3 điều đúng thứ tự quan tâm của người dùng:
(1) chuyện gì xảy ra — "đến từ phiên bản ứng dụng mới hơn"; (2) phải làm gì — "Hãy cập nhật ứng
dụng rồi nhập lại"; (3) dữ liệu có sao không — "Dữ liệu hiện tại trong máy hoàn toàn an toàn và
không bị thay đổi". Nút xác nhận disabled nên người dùng không thể vô tình đi tiếp.

**Không cần** thêm nút "Tải app mới": app là Tauri desktop, không có URL tải trong app để trỏ tới,
và thêm một nút không làm gì được (hoặc trỏ ra ngoài) còn tệ hơn không có. Nút **"Hủy" đã đủ** làm
hành động thoát. Nếu sau này muốn, chỗ đúng là thêm ở Settings > giới thiệu phiên bản, không phải
modal lỗi import.

### R8-L1 (LOW) — modal vẫn hiện 4 dòng metadata vô nghĩa

Ở case TOO_NEW, bảng metadata phía trên hiện `Phiên bản sơ đồ: N/A`, `Thời gian xuất: N/A`,
`Ứng dụng: N/A`. Trong khi Alert ngay dưới nói "tệp này được tạo bởi TaskMate mới hơn" — tức hệ
thống *biết* nó là TaskMate, nhưng vẫn in "N/A".

Nguyên nhân đọc từ code: `validationResult.envelope` chỉ được set khi validation **pass**, nên mọi
trường envelope hiện N/A ở mọi case lỗi (kể cả `corrupt`, nơi `schemaVersion: 16` là đọc được).
Ở case `corrupt` thực tế còn tệ hơn: người dùng thấy "Phiên bản sơ đồ N/A" nhưng bảng lỗi nói về
`tasks` — không có mâu thuẫn rõ ràng, chỉ là thiếu thông tin.

Đề nghị: khi payload parse được nhưng validation fail, vẫn hiện `schemaVersion` / `exportedAt` /
`app` đọc trực tiếp từ payload thô (chỉ để *hiển thị*, không dùng để quyết định gì). Với TOO_NEW,
`schemaVersion: 999` là thông tin hữu ích nhất trong cả modal — người dùng biết mình cần bản nào.

## Câu 2 — Ẩn bảng lỗi ở case TOO_NEW có làm mất thông tin?

**Không.** Đo được: `newer` → `hasTable: false`, `tableRowCount: 0`. Nội dung duy nhất bị ẩn là
dòng `envelope / schemaVersion / "Phiên bản sơ đồ (999) không tương thích (chỉ hỗ trợ phiên bản 16)"`,
và thông tin đó **đã có trong Alert** dưới dạng người đọc được. Không mất gì.

Quan trọng hơn: code chỉ ẩn bảng khi `newerAppVersionOnly` — tức **mọi** lỗi đều là `SCHEMA_TOO_NEW`.
Nếu tệp vừa mới hơn vừa hỏng, `!newerAppVersionOnly` ⇒ hiện cả Alert mới-hơn **và** bảng lỗi thật
(dòng 281-300). Đây là quyết định đúng: ẩn lỗi hỏng thật để hiện thông báo thân thiện sẽ là lỗi tệ
hơn nhiều. Đã kiểm bằng fixture `corrupt` (schema 16, bảng hỏng) — bảng hiện đủ.

## Câu 3 — "Backup cũ" có phân biệt được với "Backup hỏng" không?

**Phân biệt được ở mức nội dung, nhưng KHÔNG ở mức hình ảnh — và còn bị trùng lặp chữ.**

### R8-M1 (MEDIUM) — TOO_OLD và "hỏng" trông y hệt nhau

Đo (`older` vs `corrupt`): cả hai đều là **1 Alert đỏ "Tệp sao lưu không hợp lệ"** + **bảng lỗi
1 dòng**. Khác biệt duy nhất nằm ở chữ trong dòng bảng:

- `older`: `envelope` / `schemaVersion` / "Backup phiên bản cũ không còn được hỗ trợ…"
- `corrupt`: `tasks` / `table` / "Dữ liệu bảng tasks phải là một mảng"

Người dùng nhìn 2 ảnh gần như không phân biệt được "file của tôi cũ quá" (không phải lỗi của họ,
cần tìm bản backup khác) với "file của tôi hỏng" (file bị lỗi thật). Cả hai đều là dấu X đỏ + chữ
"không hợp lệ". Đây chính là điều fix này muốn tránh, nhưng fix chỉ xử lý được ca TOO_NEW —
TOO_OLD vẫn đi chung đường với "hỏng".

Mã nguồn cho thấy rõ nguyên nhân: `validateBackup.ts` có `code: 'SCHEMA_TOO_OLD'`, **nhưng**
`ImportPreviewModal.tsx` chỉ dùng code đó để **chọn câu mô tả** (dòng 288-290), không dùng để đổi
loại Alert hay bố cục như nó làm với `SCHEMA_TOO_NEW`.

Đề nghị: đối xử TOO_OLD giống TOO_NEW — Alert `type="warning"` riêng với tiêu đề
"Bản sao lưu quá cũ", nói rõ cần bản backup từ app ≥ v13, và **ẩn bảng lỗi** khi lỗi duy nhất là
`SCHEMA_TOO_OLD` (đúng pattern `newerAppVersionOnly`).

### R8-L2 (LOW) — cùng một câu hiện 2 lần

Case `older`: Alert description và ô "Mô tả" của bảng đều in **y nguyên**
"Backup phiên bản cũ không còn được hỗ trợ (chứa projects/milestones). Dữ liệu local không bị thay
đổi." — vì cả hai cùng đọc `LEGACY_BACKUP_MESSAGE`. Nếu làm R8-M1 (ẩn bảng khi chỉ có TOO_OLD) thì
lỗi này tự hết.

### R8-L3 (LOW) — `envelope` / `tables` / `schemaVersion` là thuật ngữ dev

Ba case lỗi đều có ít nhất một dòng bảng mà cột "Vị trí"/"Trường lỗi" in ra
`envelope`, `tables`, `schemaVersion`, `table`. Đây là tên khoá JSON nội bộ, không phải ngôn ngữ
người dùng. Riêng dòng `envelope` xuất hiện ở **3/3** case lỗi.
Đề nghị: map sang tiếng Việt ở tầng hiển thị (`envelope` → "Thông tin tệp", `schemaVersion` →
"Phiên bản sơ đồ", `tables` → "Dữ liệu bảng"), giữ nguyên giá trị gốc ở dòng Mô tả nếu cần.

## Tổng kết

`IMPORT PREVIEW UIUX: 1 MEDIUM + 3 LOW`.

| ID | mức | vấn đề |
|---|---|---|
| R8-M1 | MEDIUM | Backup quá cũ và backup hỏng trông y hệt nhau (cùng dấu X đỏ, cùng tiêu đề "không hợp lệ"); `code: SCHEMA_TOO_OLD` có sẵn nhưng chỉ dùng để đổi câu chữ, không đổi bố cục |
| R8-L1 | LOW | Metadata hiện `N/A` ở mọi case lỗi, kể cả `schemaVersion` — trong khi TOO_NEW cần đúng con số đó nhất |
| R8-L2 | LOW | Case TOO_OLD in cùng một câu 2 lần (Alert + ô Mô tả) |
| R8-L3 | LOW | `envelope` / `tables` / `schemaVersion` / `table` là tên khoá JSON trong cột người dùng đọc |

Điểm **tốt, không phải finding**: fix `SCHEMA_TOO_NEW` bằng error code thay vì so chuỗi là đúng
hướng; điều kiện `newerAppVersionOnly` (chỉ ẩn bảng khi version gate là lỗi duy nhất) là quyết định
đúng — đã kiểm bằng fixture vừa mới hơn vừa hỏng, bảng lỗi vẫn hiện.

Ảnh: `imp-newer.png`, `imp-older.png`, `imp-legacyTables.png`, `imp-corrupt.png`.
Số: `imp-report.json`.
