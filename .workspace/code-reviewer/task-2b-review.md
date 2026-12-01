# REVIEW — Task 2 Task B

Commit rà: `32bc557e` (bản đầu) + `51929b55` (follow-up va chạm tên). Reviewer: code-reviewer — không sửa code.
Cách đo: `git archive <sha>` → `/tmp/rev-b1` (`32bc557e`), `/tmp/rev-head` (`51929b55`), symlink `node_modules`, config chỉ `fs.allow`. Mọi mutation áp trên bản export rồi khôi phục (đã `diff -q` xác nhận về đúng commit).
Export đã `rm -rf`. **Đĩa cuối review: 3.8Gi trống / 228Gi (99%)** — dưới ngưỡng 5GB; không chạy thêm suite/build.

## Verdict

**1 MEDIUM / 2 LOW.** Không BLOCKER, không HIGH. Task B (hàm thuần) và follow-up `51929b55` **đúng hướng**; MEDIUM là lỗ hổng **latent** phải đóng ở Task D, không chặn B.

## MEDIUM — B-M1: adapter nhận `extraTools`/`extraToolHandlers` nhưng **không bao giờ quảng bá** chúng

`turnAdapter.ts:306` dựng `toolsForTurn` bằng `getToolsForTurnWithRemote(...)` — **không** đi qua `buildToolPayload`, **không** truyền `extraTools`. Hai field `extraTools` (`:103`) / `extraToolHandlers` (`:101`) chỉ được *kiểm* (`:155-158`), không được *dùng*.

Đo (probe trên `32bc557e`, full pair đúng key set):

```
buildTurn({ extraTools: [rosterTool], extraToolHandlers: { office_roster } })
→ prepare() resolve OK, nhưng request.tools KHÔNG chứa 'office_roster'   (hasRoster: false)
```

Hệ quả: nếu Task D truyền cặp đúng như DESIGN §5 việc 4 mà quên nối `buildToolPayload` vào P6, **turn chạy xanh, key-set check xanh, handler chết im lặng** — model không bao giờ thấy card `office_roster`. Đây đúng là nghi vấn #2 của coordinator, và nặng hơn: kể cả truyền đủ **cả hai** vẫn không được quảng bá.

Fix tối thiểu (Task D, không phải B): P6 thay `getToolsForTurnWithRemote` bằng `buildToolPayload({ shell: hostContext.shell, extraTools: input.extraTools, ... })`, và test Task D assert `request.tools` **có** `office_roster`. Thêm ca: handler-only (không `extraTools`) ⇒ throw hoặc log rõ, vì hiện `assertExtraToolKeySetMatches` bị bỏ qua đúng ở nhánh đó (`:156` chỉ chạy khi `extraTools.length > 0`).

## LOW-1 — key-set so bằng `join(',')` có thể va chạm

`toolPayload.ts:69-77`: `tools ['a','b']` vs `handlers { 'a,b': fn }` ⇒ **không ném** (đo). Thực tế không chạm tới được qua adapter vì `assertExtraToolHandlersAllowlisted` chạy trước và `'a,b'` không nằm trong allowlist. Nhưng helper export công khai, Task D gọi trực tiếp thì thành lỗ thật. Gợi ý: so mảng đã sort bằng `length + every`, hoặc `JSON.stringify`.

## LOW-2 — `extraTools` trùng tên trong cùng mảng ⇒ 2 card

Bỏ dedupe (đổi sang throw ở `51929b55`) làm mất luôn chống trùng **nội bộ** `extraTools`: đo `[roster, roster]` ⇒ `dupCount: 2`. Thực tế game chỉ có 1 tool nên thấp. Gợi ý: `new Set` theo tên trước khi append, hoặc throw.

## Đã kiểm — ĐẠT

1. **Parity không phải tautology**: `shell` bị `void` (`toolPayload.ts:78-79`) — parity đạt *bằng cách không phân nhánh*, đúng như coordinator nói. Nhưng test **có răng**: mutation `game ⇒ base.slice(0,3)` ⇒ **6 test fail**. Không xanh giả.
2. **Va chạm tên = lỗ hổng thật, coordinator đúng**: trước `51929b55`, `extraTools` trùng tên base bị bỏ im lặng; mutation "extra thắng" ⇒ test dedupe fail. Sau `51929b55`: `ExtraToolCollidesWithBaseError` ném **trước** `runLoop` (hàm thuần), test `toThrow('EXTRA_TOOL_COLLIDES_WITH_BASE: office_roster')` + ca âm (không trùng ⇒ append, `base.length + 1`). Đúng hướng (a).
3. **Prototype key không bypass**: `Object.hasOwn` chặn `__proto__`, `constructor`, `toString` — probe cả 3 đều `EXTRA_TOOL_NOT_ALLOWLISTED`.
4. **Không dead import**: `toolPayload.ts` chỉ import `AiToolDefinition` + `getToolsForTurnWithRemote` (đều dùng); adapter vẫn dùng `IntentLabel`. `tsc --noEmit` sạch trên commit.
5. **`getToolsForTurnWithRemote` không bị vỡ**: `git diff 4e0d5558 32bc557e -- src/services/ai/chatTurnTools.ts` rỗng; `RemoteTurnToolOptions` giữ nguyên.

## Số đo (export sạch, không shim)

| Bộ | `32bc557e` | `51929b55` |
|---|---|---|
| `toolPayload.test.ts` | 11/11 | **12/12** |
| `aiTools.test.ts` | 63/63 | 63/63 |
| `chatTurnRemoteTarget.test.ts` | 1/1 | 1/1 |
| `AIChatDrawerMcpToggle.test.tsx` | 1/1 | 1/1 |
| 8 suite adapter (golden/test/guard/roster/prelude/abortSignal/resolvers/harness) | 35/35 | 35/35 |
| Chung 12 file | 111/111 | — |
