# Quick 261128-kos: Gom useNotifications thành shared subscription

**Mục tiêu:** Fix finding 2 performance — 3 mount `useNotifications` tạo 3 liveQuery 6 bảng + 3 interval 10s. Giữ nguyên AppIntelliJ.tsx (kh6) và các phạm vi session khác.

## Approach

- Thay `useLiveQuery` + `useEffect` clock trong hook bằng module-level store keyed by `TaskPlannerDatabase`.
- Store chạy 1 clock (đổi phút, không 10s) + 1 Dexie `db.on('changes')` subscription; recompute snapshot khi clock đổi hoặc DB đổi. Refcount subscriber: start khi subscriber đầu tiên đăng ký, cleanup interval + changes observer khi subscriber cuối rời.
- `useNotifications(db)` dùng `useSyncExternalStore` để subscribe; mọi caller cùng db chia sẻ chung snapshot. Không stale db: key store theo instance db, clone snapshot immutable mỗi recompute.
- Clock vẫn lấy `getTodayDateString()` + `dayjs().format('HH:mm')` như cũ; interval 60s + edge trigger đúng giờ (test fake timers cũ advance 70s phải vẫn pass). SQL query giữ nguyên khoảng 14 ngày/index.
- Test: giữ tests/hooks/useNotifications.test.ts (3 case cũ phải pass), thêm test chia sẻ 1 subscription giữa 2 hook + refcount cleanup.

## Files

- `src/hooks/useNotifications.ts` (rewrite)
- `tests/hooks/useNotifications.test.ts` (bổ sung test singleton)

## Không đụng

- AppIntelliJ.tsx, WorkbenchLayout.tsx, NotificationPanel.tsx (hook tự đồng nhất; không cần sửa caller)
- TaskTable.tsx, doc set, splash, GitHub sync, Notes view, bundle config.

## Verification

- `npx vitest run tests/hooks/useNotifications.test.ts`
- `npx eslint src/hooks/useNotifications.ts tests/hooks/useNotifications.test.ts`
- Commit attribution; không push.
