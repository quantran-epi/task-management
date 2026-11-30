---
phase: quick
plan: 261130-lie
type: execute
wave: 1
depends_on: []
files_modified:
  - src/components/ai/office/TeamWorkspace.tsx
  - tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx
autonomous: true
requirements:
  - UI-REVIEW-V3-CONFLICT-BANNER-GATE
user_setup: []
---

<objective>
Fix UI review vòng 3 LOW: TeamWorkspace conflict Alert hiện do `hasApprovalConflict(snapshot)` quét mọi `step.resultPreview` giữ lại 200/agent; conflict cũ vẫn hiện sau resolve/Stop. Gate banner bằng `pendingApprovals.length > 0 && hasApprovalConflict(snapshot)`. Giữ copy cố định, không raw message, không đụng coordinator/backup/repo logic hay phase 2 UI contract.
</objective>

<threat_model>
Không có security boundary mới. Chỉ đổi điều kiện render banner; không render raw tool result, không ghi DB, không gọi network. Không lưu secret hay tool output vào UI state.
</threat_model>

<tasks>
<task type="auto">
  <name>Task 1 — Gate conflict Alert theo pending approval hiện tại</name>
  <files>src/components/ai/office/TeamWorkspace.tsx, tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx</files>
  <behavior>
    - Alert `APPROVAL_CONFLICT_COPY` chỉ render khi `snapshot.pendingApprovals.length > 0 && hasApprovalConflict(snapshot)`.
    - Giữ nguyên `hasApprovalConflict` thuần và copy cố định; không đọc `message` thô, không tạo card giả, không đổi `approvalAgentId` hay `onResolveApproval`.
    - Test cập nhật: (a) có step result APPROVAL_ALREADY_PENDING nhưng `pendingApprovals` rỗng (sau resolve/Stop) → KHÔNG hiện banner; (b) còn pending card + conflict result → hiện banner; (c) pending card nhưng không conflict → không hiện.
  </behavior>
  <action>
    Đọc block `src/components/ai/office/TeamWorkspace.tsx` quanh conflict Alert và test `tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx` một lần. Sửa điều kiện render và bổ sung 2 test case. Không đụng file khác; commit riêng, KHÔNG push.
  </action>
  <verify>
    <automated>npx vitest run tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx --bail=1 && npx tsc --noEmit && npx eslint src/components/ai/office/TeamWorkspace.tsx tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx</automated>
  </verify>
  <done>Banner conflict không còn hiện sau resolve/Stop; targeted test + tsc + scoped eslint sạch; commit riêng.</done>
</task>
</tasks>

<output>
Một commit `fix(261130-lie): ...`. Tạo `.planning/quick/261130-lie-fix-ui-review-v-ng-3-low-teamworkspace-t/261130-lie-SUMMARY.md` status complete (uncommitted). Báo coordinator SHA + kết quả thật; không npm test, không Telegram/outbox, không push.
</output>
