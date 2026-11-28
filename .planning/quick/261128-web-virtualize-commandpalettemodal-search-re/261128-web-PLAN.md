---
phase: quick-261128-web
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/components/palette/CommandPaletteModal.tsx
  - src/components/palette/__tests__/CommandPaletteModal.test.tsx
autonomous: true
requirements: [261128-web]
---

<objective>
Virtualize danh sách kết quả trong `CommandPaletteModal`: thay `List dataSource={filteredItems}` bằng `VirtualizedList` có sẵn tại `src/workbench/virtual/VirtualizedList.tsx`. Giữ nguyên SearchInput, prefix filter, cheatsheet, Empty, Arrow/Enter, hover selection, category tag, Ant Design. Chỉ sửa list results; không đụng cheatsheet (6 entry cố định).

Trace toàn app đã xác nhận đây là list lớn duy nhất đáng virtualize ngay; các list khác (chat transcript, agent log, tree, code viewer, preview) có item cao thay đổi / expand-collapse / follow-bottom / drag / highlight theo ref — KHÔNG virtualize.

</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
</execution_context>

<context>
@.planning/STATE.md
@CLAUDE.md
@src/components/palette/CommandPaletteModal.tsx
@src/workbench/virtual/VirtualizedList.tsx
@src/workbench/search/SearchEverywhereModal.tsx
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Regression test cho palette results virtualized + keyboard</name>
  <files>src/components/palette/__tests__/CommandPaletteModal.test.tsx</files>
  <behavior>
    - Seed >=40 task rows vào fake db, mở modal, gõ query khớp tất cả; assert số node results trong DOM nhỏ hơn số kết quả (VirtualizedList fallback hiển thị tối đa 25 trong jsdom).
    - ArrowDown/ArrowUp + Enter vẫn chọn đúng item; danh sách rỗng vẫn hiện "Không tìm thấy kết quả phù hợp"; prefix `> @ # ! +` vẫn lọc đúng category.
  </behavior>
  <action>
    Tạo test theo pattern `src/views/__tests__/NotesPopoutView.test.tsx` (`// @vitest-environment jsdom`, `fake-indexeddb/auto`, unique db name, cleanup/close). Wrap `ThemeAppHolder` + ConfigProvider như các test AntD khác. Render `CommandPaletteModal` với db inject, mock onNavigate/onClose/onOpen*. Không mock VirtualizedList. Test phải RED trước Task 2 (List render full 40+ item).
  </action>
  <verify>
    <automated>npx vitest run src/components/palette/__tests__/CommandPaletteModal.test.tsx --bail=1</automated>
  </verify>
  <done>Test tồn tại, RED ở Task 1, GREEN sau Task 2; không chạy full suite.</done>
</task>

<task type="auto">
  <name>Task 2: Thay List bằng VirtualizedList tại results</name>
  <files>src/components/palette/CommandPaletteModal.tsx</files>
  <action>
    Import `VirtualizedList` từ `../../workbench/virtual/VirtualizedList`. Trong branch `filteredItems.length > 0` (khoảng dòng 577-618), thay `<List size="small" dataSource={filteredItems} renderItem={(item, idx) => ...} />` bằng `<VirtualizedList items={filteredItems} height={380} estimateSize={() => 56} scrollToIndex={selectedIndex} role="listbox" aria-label="Kết quả tìm kiếm lệnh" renderItem={(item, idx) => ...} />`. Giữ nguyên 100% JSX bên trong `ListItem` (icon, Text, subtitle, category tag, onClick, onMouseEnter, style selected). Bỏ outer `<div style={{ maxHeight: 380, overflowY: 'auto' }}>` vì VirtualizedList đã có height/overflow; Empty branch giữ nguyên. Giữ `List`, `ListItem` import vì cheatsheet vẫn dùng. Không đổi logic search, state, keyboard handler, Tauri event, file worker/milestone.
  </action>
  <verify>
    <automated>npx vitest run src/components/palette/__tests__/CommandPaletteModal.test.tsx --bail=1 && npx tsc --noEmit</automated>
  </verify>
  <done>Results render qua VirtualizedList; keyboard/hover/empty/prefix không đổi; test GREEN; tsc sạch ngoài lỗi pre-existing đã biết ở file worker khác.</done>
</task>

<task type="auto">
  <name>Task 3: Self-review + Chrome thật + commit riêng không push</name>
  <files>src/components/palette/CommandPaletteModal.tsx, src/components/palette/__tests__/CommandPaletteModal.test.tsx</files>
  <action>
    1. Self-review `git diff` đúng 2 file; xác nhận không stage file worker đang modified (CRDetail/DocumentSet/EditorArea/layoutStore/CRExplorer/svgfix).
    2. Scoped vitest (2 file: palette test + SearchEverywhere test nếu có) + tsc. KHÔNG full suite.
    3. Chrome thật qua Playwright channel chrome headless, profile riêng /tmp, dev server riêng nếu cần: mở command palette, seed data sample có >=40 task, gõ query, kiểm tra DOM chỉ có ~25 row ảo, Arrow/Enter chọn đúng, empty state, chụp light/dark trong thư mục quick. Đóng hẳn browser + dev process.
    4. Commit code riêng với attribution; KHÔNG push; báo hash + files + test results.
  </action>
  <verify>
    <automated>npx vitest run src/components/palette/__tests__/CommandPaletteModal.test.tsx --bail=1 && npx tsc --noEmit</automated>
  </verify>
  <done>Diff sạch, scoped tests/tsc pass, Chrome verify render đúng, commit local tồn tại, không push.</done>
</task>

</tasks>

<verification>
- `npx vitest run src/components/palette/__tests__/CommandPaletteModal.test.tsx --bail=1`
- `npx tsc --noEmit`
- Chrome thật: query results render ảo, Arrow/Enter/empty/prefix đúng, light/dark.
- `git status --short`: file worker khác nguyên vẹn.
</verification>

<success_criteria>
- CommandPaletteModal search results không map toàn bộ filteredItems ra DOM.
- Keyboard/hover/empty/prefix/AntD không regression.
- Scoped tests + tsc pass; Chrome verified; commit local, không push.
</success_criteria>
