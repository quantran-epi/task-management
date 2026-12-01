# Cluster 1 debt — `tests/views tests/workbench tests/hooks`

- Rev export: **`beba714c`** (dựng lại tại `/tmp/debt`, có `src-tauri`)
- Kết quả gốc: **35 fail / 225 pass / 260**
- Sau khi soi: **0 bug thật**, 33 stale-pin, 2 harness.

## (a) Race đã loại — không phải bug

Lệnh xác nhận (cây sạch, chỉ 1 file, 1 case):

```
npx vitest run tests/views/ChangeRequestDetailView.test.tsx -t "renders a stats strip"
→ Tests  1 passed | 25 skipped (26)
```

Case chạy một mình **xanh** ⇒ `GHI CHÚ = 0` là race của `crNotesCount` (`useLiveQuery` async) khi case trước để lại `db`/render chưa settle, không phải lỗi query `.where('entityId')`. Coordinator đã giao implement-worker chờ `waitFor`. ⇒ **cụm 1 = 0 bug thật**.

## (b) Số liệu — khớp 35

| file | n | khớp bảng cũ |
|---|---|---|
| `tests/views/TeamWorkspaceView.test.tsx` | 13 (6 header + 2 lead-cap + 2 usage + 1 aria + 1 label + 1 source-pin) | ✓ |
| `tests/views/ChangeRequestDetailView.test.tsx` | 8 (3 link-modal + 3 change-event + 1 `/Spec/` + 1 stats race) | ✓ |
| `tests/views/ConfigProfilesView.test.tsx` | 5 | ✓ |
| `tests/views/SettingsView.test.tsx` | 3 | ✓ |
| `tests/workbench/CRExplorer.test.tsx` | 3 | ✓ |
| `tests/views/PlannerView.test.tsx` | 2 | ✓ |
| `tests/views/NotesView.test.tsx` | 1 | ✓ |
| **tổng** | **35** | = 260 − 225 ✓ |

Không lệch file nào.

## (c) `TeamWorkspaceView` + cap `MAX_LEADS`

**Có test khoá cap rồi** — ở tầng repo, không phải tầng view:

`tests/services/ai/office/aiOfficeRepo.test.ts:455`
```ts
// The product rule the other lead fixtures seed around: one director seat. Without this case
// someone could raise MAX_LEADS and every test would still pass.
it('keeps one director seat: a second lead is refused', async () => {
  await createLead({ ...EMPLOYEE, name: 'An' }, db);
  await expect(createLead({ ...EMPLOYEE, name: 'Bình' }, db)).rejects.toThrow(/1 ghế director/);
  expect(await listLeads(db)).toHaveLength(1);
});
```
⇒ **không phải lỗ hổng test**. Hàng rào sản phẩm (`aiOfficeRepo.ts:185`, `count() >= MAX_LEADS` trong transaction) đã được khoá.

**Nhưng** 2 case view trong `TeamWorkspaceView.test.tsx` (dòng `654`, `877`) gọi `createLead` lần thứ 2 trong cùng `beforeEach` đã tạo lead #1 ⇒ ăn `LEAD_CAP_MESSAGE`. Đó là **fixture sai**, không phải cap sai.

Đề xuất (không tự sửa): seed lead #2 thẳng qua Dexie, theo đúng mẫu đã có ở `tests/services/ai/office/aiTeamRepo.test.ts:88` (`seedLead` dùng `db.aiLeads.add({...})`):

```ts
// Product caps leads at 1; this fixture needs a second persisted lead to test the picker.
await db.aiLeads.add({ ...lead, id: crypto.randomUUID(), name: 'Cường Vũ', createdAt: now, updatedAt: now });
```
`aiLeads` schema `'id, name, model, createdAt'` ⇒ `add` trực tiếp hợp lệ, không đụng cap. **Không cần thêm case khoá cap** (đã có ở repo level).

## (d) NotesView probe A/B — xác nhận harness

Probe cùng fixture, chạy 2 lượt có/không `ThemeAppHolder`:

| biến thể | `clipboard.writeText` | toast "đã sao chép prompt" |
|---|---|---|
| không holder (test hiện tại) | 1 | **không thấy** |
| có holder | 1 | **thấy** |

⇒ Clipboard **vẫn copy đúng**; chỉ `message.success(...)` không render vì `useMessage()` ngoài `<App>` trả `message = {}`. Cùng gốc với 12 case cụm 2. Phân loại: **harness**, cách sửa là bọc `ThemeAppHolder` (không sửa app).

## Bảng phân loại cụm 1 (chốt)

| loại | n |
|---|---|
| stale-pin | 32 |
| harness | 2 (`ChangeRequestDetailView` × 2: `fireEvent.change` trên `null`) |
| race / test hygiene | 1 (`ChangeRequestDetailView` stats strip) |
| bug thật | **0** |
| **tổng** | **35** |

Ghi chú: bảng chi tiết trong `DEBT-SCAN.md` trước đó ghi `stale 32, harness 2, bug thật 1`; mục (a) chuyển case stats-strip từ "có-vẻ-bug-thật" sang **race (test hygiene)** ⇒ cụm 1 còn **0 bug thật**.
