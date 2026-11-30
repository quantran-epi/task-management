# Task 4 DESIGN review — bọc scheduler (zero behavior change)

Nguồn: `.workspace/solution-architect/task4-design.md` (commit `23661084`).
Reviewer: `solution-architect-reviewer`. Design-only; không sửa `src/`, không sửa DESIGN.

## VERDICT: **APPROVE-WITH-CHANGES**

Hướng BỌC đúng, leaf `turnOwner.ts` đáng giữ, guard **có giá trị thật** (không phải dead code).
Nhưng 2 lỗi phải sửa trước khi thi công, 1 doc sai, 2 LOW test-hygiene.

---

## Findings

### T4-HIGH-1 — Guard đặt ở `AIChatDrawer.tsx:652` là render body ⇒ **crash trắng**, không phải "lỗi người dùng thấy"

Design §1.2:37 nói: *"Ngay sau khi có `currentScope`, gọi guard; ném ra lỗi người dùng thấy được thay vì submit"*.

Bằng chứng:
- `AIChatDrawer.tsx:652-654` là **const trong thân render** (sau các `useEffect`, trước mọi `return`), chạy **mỗi render** — không nằm trong `try/catch`, không trong handler.
- **Không có ErrorBoundary nào bọc app**: `grep -rn "ErrorBoundary|componentDidCatch|getDerivedStateFromError" src` → chỉ 2 hit, đều là re-export `AlertErrorBoundary` (`src/components/ui/alert.tsx:8`, `index.ts:7`), **0 site sử dụng**. React 19: throw trong render mà không có boundary ⇒ unmount cả cây.

Hệ quả: đúng loại input mà guard nhắm tới (xem T4-MEDIUM-1) sẽ **làm trắng cả drawer/popout** thay vì "chặn submit". Tệ hơn hành vi hiện tại ⇒ phá chính claim "zero behavior change" (§6.1) và đảo ngược mục đích guard.

**Fix (chọn 1):**
- (khuyến nghị) Chuyển assert xuống **đường gửi**: `AIChatDrawer.tsx:1591` (`effectiveScope`) hoặc ngay trước `registry.submit` `:1831` — đúng chỗ "trước khi tạo queue entry". Surface bằng `appMessage.error(...)` hoặc card kiểu `RefusedSendError` (`:145`) đã có, KHÔNG throw trong render.
- Hoặc validate tại 2 điểm nạp (T4-MEDIUM-1) và fallback `{type:'global'}`; khi đó guard ở send path vẫn giữ làm backstop.

### T4-HIGH-2 — Allowlist (d1) như spec **đỏ ngay lần chạy đầu**; composition sai

Chạy đúng regex của design (`from\s+['"][^'"]*conversationRuntimeRegistry['"]`) trên `src`:

```
src/components/ai/AIChatDrawer.tsx
src/components/ai/AIOfficeGame.tsx
src/components/ai/ActiveAiTurnIndicator.tsx
src/components/ai/__tests__/aiOfficeGameChat.test.ts   ← test, KHÔNG có trong ALLOWED
src/components/ai/aiOfficeGameChat.ts
src/components/ai/runtime/requestRegistry.ts
src/components/ai/runtime/tabRuntimes.ts
src/components/ai/runtime/turnAdapter.ts
src/components/ai/runtime/useChatTurn.ts
src/hooks/useTeamRunTeardown.ts
```

- `grep -c conversationRuntimeRegistry src/components/ai/runtime/conversationRuntimeRegistry.ts` = **0** ⇒ registry **không tự import**, nên entry `'.../conversationRuntimeRegistry.ts', // tự nó` trong ALLOWED (`task4-design.md:196`) là **file ma**, không bao giờ xuất hiện.
- File thứ 10 thật là `__tests__/aiOfficeGameChat.test.ts` (`:37` import `resetSharedRegistry, awaitRetiredRegistries`).
- Idiom `chatDlp.structure.test.ts:63` có `if (file.includes('__tests__')) continue;` ⇒ nếu Task 4 copy nguyên idiom (design §5.2 dẫn đúng idiom này), walk **đã lọc test** ⇒ 9 file, trong khi ALLOWED liệt kê 10 (kèm registry-self) ⇒ `toEqual` **đỏ**.

Nguy hiểm: đỏ ngay bước §7.2 ("phải xanh trước khi sửa src") ⇒ worker dễ "xoá 1 entry cho xanh" — đúng điều coordinator lo.

**Fix:** chốt filter tường minh. Khuyến nghị giữ lọc `__tests__` ⇒ **ALLOWED = 9 file** (bỏ dòng `conversationRuntimeRegistry.ts // tự nó`); (d1) assert đúng 9. Nếu muốn tính cả test: bỏ registry-self, thêm `__tests__/aiOfficeGameChat.test.ts`, và KHÔNG lọc.

---

### T4-MEDIUM-1 — §0 "không có đường nào" là **quá mạnh**; có 2 cửa nạp không validate đưa được `type:'team'` vào drawer hôm nay

Design §0:10-15 và §6.1:244 khẳng định không tồn tại đường `type:'team'` vào drawer, nên "zero behavior change". Sai một phần:

1. `src/views/AIPopoutView.tsx:60-64` — dựng `activeScope` từ **URL hash** `?scopeType=` rồi cast `as ChatScopeType` **không validate**, truyền xuống drawer (`:315`). Mở popout với `#...?scopeType=team` là `type:'team'` vào thẳng `internalScope` → `currentScope`.
2. `src/context/AIChatContext.tsx:62-65` — rehydrate scope từ `localStorage['planner:ai_chat_scope']`, chỉ kiểm `typeof parsed.type === 'string'`, **không kiểm union**.

Đúng: **không có đường UI bình thường** (`chatScopeForAgent` 0 caller production — xác nhận; `TeamWorkspace` dùng `AiChatWidget` riêng, không phải drawer — xác nhận). Nhưng "không có đường nào" thì sai.

Hệ quả kép:
- (a) **Guard là backstop thật, không phải dead code** ⇒ ủng hộ hướng "giữ guard" của coordinator. `turnOwner.ts` đáng giữ.
- (b) Nhưng kết hợp T4-HIGH-1: chính 2 cửa này là input guard sẽ gặp, và đặt guard ở render sẽ **crash** đúng lúc đó.

**Fix:** sửa §0/§6.1 thành: *"không có đường UI bình thường; có 2 cửa nạp chưa validate (popout hash, localStorage) có thể inject `team`; guard là backstop nên không dead."* Tuỳ chọn rẻ: validate union tại 2 cửa, fallback `{type:'global'}`.

---

### T4-LOW-1 — d3 regex **quá tải cam kết**: bỏ sót indirection

Design §5.2:213 nói d3 bắt được "nếu ai đó viết sau này". Thực tế: regex literal `team:` trong đối số `conversationKeyOf(`/`conversationKeyForTab(` bắt được `team:` + id cùng dòng (template/`'team:' + id`), **bỏ sót**:
```ts
const k = 'team:' + id;          // biến trung gian
conversationKeyOf({ conversationId: k });
```
Ghi rõ giới hạn + `ponytail:`; bất biến thật nằm ở **d1** (không importer mới) + **d2** (office không import). d3 chỉ là bonus, đừng coi là đủ.

### T4-LOW-2 — c2 index phải chạy trên source **đã strip comment**

`src/hooks/useTeamRunTeardown.ts` doc comment `:8-9` chứa nguyên văn `abortAllChatTurns('app-exit')` (**có paren**). `indexOf('abortAllChatTurns(')` khớp **comment ở dòng 9** trước call thật ở **dòng 24**; `disposeAllRuns(` chỉ có ở call thật (`:25`) vì comment `:11` không có paren. Hiện `9 < 25` vẫn pass **nhưng vì lý do sai**, và reorder comment là gãy. Fix: dùng đúng `stripComments` (file design đã dẫn idiom) trước khi lấy index. Khi đó `24 < 25` — đúng call-vs-call.

---

## Trả lời 5 câu coordinator hỏi

1. **`turnOwner.ts` dead? Guard 652 có giá trị?** Leaf KHÔNG dead — giữ. Guard có giá trị thật vì 2 cửa nạp chưa validate (T4-MEDIUM-1). NHƯNG vị trí 652 (render) sai → chuyển xuống send path (T4-HIGH-1). Không cần drop leaf, không cần "chỉ giữ structural test".
2. **Guard 652 có thể làm đỏ test?** Không: 3 call site `registry.submit` production (`AIChatDrawer:1831`, `AIOfficeGame:1156`, `useChatTurn:174`); drawer dùng `effectiveScope = overrideScope ?? currentScope` (`:1591`); không test nào mount drawer với propScope `team`. Guard ở send path không đỏ test hiện có. Vấn đề không phải test-đỏ mà là crash-trắng.
3. **d1 allowlist:** sai — xem T4-HIGH-2. Registry không tự import; file thứ 10 là `__tests__/aiOfficeGameChat.test.ts`; với idiom lọc `__tests__` thì ALLOWED phải là **9**, bỏ dòng registry-self.
4. **d3 regex:** bỏ sót indirection — T4-LOW-1.
5. **c2 order:** 24 < 25 đúng sau khi strip comment; naive index bị comment dòng 9 làm nhiễu — T4-LOW-2.

## Điều kiện để APPROVE IMPLEMENT
Sửa T4-HIGH-1 (chuyển guard) + T4-HIGH-2 (allowlist 9) + T4-MEDIUM-1 (reword §0). Hai LOW ghi vào chú thích test.
