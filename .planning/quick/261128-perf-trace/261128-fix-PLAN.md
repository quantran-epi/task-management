# Quick 261128 FIX — Perf: docs autosave fan-out + notification cos

## Mục tiêu

Giảm chi phí lặp lại khi autosave Docs và bỏ polling thừa của desktop notification. Giữ hành vi publish status đúng (Failed > Warning > Publishing > Local changes > In sync > Never published), giữ notification realtime theo mutation/clock, không dependency mới.

## Task 1 — Docs publish status cache theo (docIds, db) mutations

Vấn đề: `DocsExplorer` re-run `getDocumentPublishStatuses` (N doc IDB reads + SHA-256 + set/published queries) trên mỗi `allNotes` array đổi dù chỉ autosave 1 doc.

Cách sửa tại state owner (repository/cache level):
- Thêm cache module-level keyed by db instance trong `documentSetRepo`: lưu `{docIds key, result, revision}`.
- `getDocumentPublishStatuses` chỉ recompute khi revision của các bảng liên quan (`notes`, `documentSets`, `publishedDocuments`, `publishAttempts`) đổi; revision lấy từ `db.on('changes')` (Dexie changes observer), tăng ở write transaction thực tế. Cache trả bản copy immutable cho caller.
- Vẫn trả status đúng ngay sau mọi write; invalidation dựa trên changes observer, không phải render.
- Không đổi signature public; caller khác vẫn dùng được.

## Task 2 — Worker search không gửi lại body notes khi notes array đổi

Vấn đề: `useDocWorkerSearch` effect deps `[notes, query, loadSearchNotes]`; mỗi notes array mới (do autosave) postMessage toàn bộ corpus kể cả query không đổi.

Cách sửa:
- Tách 2 nguồn: `query` thay đổi → recompute; `notes` array đổi → chỉ update ref, không recompute nếu query giữ nguyên (tránh rewrite corpus trên autosave). Re-run khi query đổi hoặc notes **identity set** đổi theo document ids? Chọn đơn giản: chỉ recompute on `query` change; corpus cũ vẫn đúng vì search match theo query, và index/body mới sẽ được dùng ở lần query tiếp theo. Ghi rõ `ponytail:` nếu cần refresh corpus định kỳ.
- Dùng `notesRef.current = notes` mỗi render; effect chỉ phụ thuộc `[query, loadSearchNotes]`.
- Giữ test existing trong `src/hooks/__tests__/useDocWorkerSearch.test.ts`.

## Task 3 — Notification cos: bỏ interval 10s

Vấn đề: `useDesktopNotification` giữ `useLiveQuery` settings riêng + `setInterval(10000)` + IPC permission mỗi lần; dù snapshot notif đã chia sẻ.

Cách sửa:
- Gom resolved notification settings + `browserNotificationsEnabled` vào `NotificationState` trong shared store (`useNotifications.ts`): buildSnapshot đã đọc `NOTIFICATION_SETTINGS_KEY`; thêm đọc legacy key rồi set `settings` + `isEnabled` vào snapshot.
- `useDesktopNotification` đọc settings từ `notifications` prop, bỏ `useLiveQuery` và interval. Chạy dispatch trong effect phụ thuộc snapshot identity. Giữ seed/dedup/sessionStorage behavior.
- Permission IPC: cache granted state module-level? Giữ nguyên mỗi dispatch (chỉ khi snapshot đổi) — đủ.
- Update tests: `tests/hooks/useNotifications.test.ts`, `tests/hooks/useDesktopNotification.test.ts`.

## Verification

- `npx tsc --noEmit`
- `npx vitest run tests/hooks/useNotifications.test.ts tests/hooks/useDesktopNotification.test.ts src/hooks/__tests__/useDocWorkerSearch.test.ts tests/workbench/DocumentSetDetail.test.tsx` (chọn đúng path tồn tại)
- `npx eslint` các file đổi
- Chrome thật nếu logic UI thay đổi (theo memory review-and-browser-verify) — tối thiểu UAT Docs autosave + notification panel; đóng process sau khi xong.
- Commit atomic trên `pre-v1.6-baseline` theo rule repo; không push. Báo hash cho điều phối ngay.
