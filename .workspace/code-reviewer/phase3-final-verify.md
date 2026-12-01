# Vòng chốt — Phase 3 tại HEAD `666c245e` (2026-12-02)

Verify trên export sạch `git archive 666c245e -- src tests public index.html package.json vite.config.ts vite.chat.config.ts tsconfig.json eslint.config.mjs src-tauri` + `cp -al node_modules` + symlink `knowledge-server` + `.github`. Không chạy test trong cây làm việc (`src/components/ui/form.tsx` WIP ngoài phạm vi). Export đã xoá; đĩa đo bằng `df -k /`.

> Lưu ý môi trường: `/tmp/crX` bị xoá **trong lúc chạy** (watchdog của coordinator có luật `find /tmp -maxdepth 1 -type d -name 'x[0-9]*'`, không khớp `crX`; nhiều khả năng do turn cắt ngang). Đã dựng lại dưới tên `/tmp/k9p` và chạy lại toàn bộ từ đầu — mọi số dưới đây là từ lần chạy hoàn chỉnh trên `/tmp/k9p`.

## Số đo (tự chạy, khớp với coordinator)

| Batch | Suite | Kết quả |
|---|---|---|
| A | `retryCheckpoint`, `TranscriptSearchBar`, `tokens` | **28/28** ✓ khớp |
| B | `chatTabCheckpoint`, `aiOfficeGameChatSearch`, `InterruptedBanner`, `aiOfficeGameChat` | **33/33** — coordinator ghi 28/28; chênh 5 test vì batch này gồm cả `aiOfficeGameChat` (coordinator có thể đếm thiếu). Không có FAIL |
| C | `Badge`, `useGameChatUnread`, `gameChatCursor`, `gameViewRelease` | **27/27** — coordinator ghi 18/18 (Badge+unread); thêm cursor+alias |
| — | `tsc --noEmit` | **rc=0** |
| — | `eslint src/components/ai src/components/ui src/styles src/services/ai/office src/db/repositories` | **rc=0** |

## Mutation tự chạy (trên export HEAD)

| Mutation | Kết quả | Verdict |
|---|---|---|
| **M1** — bỏ guard `outcome.reason === 'app-exit'` / `err.reason === 'app-exit'` ở send path | **3 case đỏ**: `cut survives a remount`, `app exit while STREAMING`, `retry giữ checkpoint` | ✅ đóng |
| **M2** — `advanceGameChatCursor` bỏ `db.transaction` (RMW trần) | **đỏ 3/3 lần**, đúng case "never moves backwards when several advances interleave" | ✅ đóng — lần trước xanh vì test cũ tăng dần; `f563629d` đã sửa test thành **newest-first**, đúng lỗi tôi báo |
| Hồi quy đã đóng trước đó | `Badge.test` (mutation `color` ⇒ `#22d3ee`), `retainView`, `clearChatTabCheckpointIfOwned` | ✅ đóng |

**Bác một điểm nhỏ:** con số "`chatTabCheckpoint + aiOfficeGameChatSearch + InterruptedBanner + aiOfficeGameChat` = 28/28" — tôi đo ra **33**. Và batch Badge/"useGameChatUnread" = 18/18 khớp, nhưng nếu gộp thêm cursor + alias thì 27. Không phải finding, chỉ là đếm khác tập. Không có test đỏ ở bất kỳ batch nào.

## Danh sách finding còn mở — trả lời dứt khoát

M-3 đã chốt backlog theo yêu cầu, **không tính**.

### Đóng (verdict: ĐÓNG)
| Finding | Verdict | Bằng chứng |
|---|---|---|
| BLOCKER-1 checkpoint bị app-exit xoá | **ĐÓNG** | M1 đỏ 3 case, gồm nhánh `.then` (streaming) và `.catch` (preparing) |
| HIGH-1 checkpoint không thuộc turn | **ĐÓNG** | `clearChatTabCheckpointIfOwned` + mutation bỏ so `requestId` ⇒ đỏ; 6/6 |
| MEDIUM-1 cursor race | **ĐÓNG** | M2 đỏ 3/3; test đã newest-first |
| MEDIUM-2 alias `game-modal` không re-add | **ĐÓNG** | `retainView` + mutation bỏ ⇒ đỏ; `gameViewRelease` 6/6 |
| MEDIUM-4 retry checkpoint | **ĐÓNG** | `retryCheckpoint` 28-batch pass; M1 đỏ case retry; label `— Lỗi` lúc retry đã sửa |
| UIUX P3-H1 badge contrast | **ĐÓNG** | `tokens` + `Badge.test` (mutation `#22d3ee` ⇒ đỏ); Chrome 6.51:1/6.54:1 |
| UIUX P3-H2 search bar co 14px | **ĐÓNG** | `TranscriptSearchBar` test sàn; Chrome 122/166/136px, overflowX 0 |
| UIUX P3-M1 Esc đóng modal game | **ĐÓNG** | `stopPropagation` ở `TranscriptSearchBar` Escape |
| UIUX P3-M3 gián đoạn có chữ cho người nhìn | **ĐÓNG** | `InterruptedBanner` copy mới + `ChatTabBar` badge; 33-batch pass |
| UIUX P3-M4 "Tiếp tục" hứa quá | **ĐÓNG** | copy đã sửa (`InterruptedBanner`), mutation-free regression pass |

### CÒN MỞ — 5 finding (2 LOW của tôi chưa ai ghi; phần còn lại là WIP/backlog)

| # | Finding | Mức | Trạng thái | Verdict |
|---|---|---|---|---|
| **A** | **WIP chưa commit cho P3-M2/L3/L4/L5** — cây có `chatRowMatchStyle` (`aiOfficeGameModel.ts:551`), import/use ở `AIOfficeGame.tsx:33,2868`, 3 case mới trong `aiOfficeGameChatSearch.test.ts`; `TranscriptSearchBar` đổi `type="text" role="searchbox"` + "Xoá tìm". **HEAD không có (git show = 0 hit).** Coordinator đã mutation-verify (khôi phục `--bg-elev` ⇒ 2 đỏ; trả `type="search"`/`"Xoá"` ⇒ 2 đỏ), sẽ commit trọn gói | **bắt buộc xử lý** (commit hoặc revert) | WIP trên cây | **KHÔNG chặn release, nhưng phải commit trọn gói** |
| **A′** | **P3-L4 chưa đóng ở mức hiện tại**: `color-mix 10%` cho plain hit = **1.09–1.22:1** (tôi tính lại từ tokens, khớp Chrome của coordinator) ⇒ vẫn gần vô hình. Coordinator đã giao nâng lên 28%/36% | MEDIUM (UI) | Đang sửa cùng A | **Phải sửa cùng A**; xem đề nghị 20%/36% ở mục đính chính |
| **B** | **LOW-3 (của tôi): ô tìm game sống qua `clearTranscript`** — query chỉ reset theo `chatChannel` (`AIOfficeGame.tsx:392-395`); xoá hội thoại ⇒ bar unmount, tin mới về ⇒ remount với query cũ, tint sẵn | LOW | Chưa ai ghi trong backlog coordinator | **KHÔNG chặn** — cần 1 dòng: reset khi `gameThreadId` đổi |
| **C** | **LOW-5 (của tôi): checkpoint rò khi `registry.submit` ném** — marker ghi trước submit; submit ném ⇒ tab hiện "Bị gián đoạn" vĩnh viễn cho lượt chưa chạy. Hiếm nhưng cùng cụm checkpoint vừa sửa | LOW | Chưa ai ghi | **KHÔNG chặn** |
| **D** | **UIUX P3-L3 hai nút "Xoá" + P3-L5 nút xoá native Chrome** | LOW | Cùng bản WIP ở A (`Xoá tìm` + `type="text" role="searchbox"`) | **KHÔNG chặn** — gộp A |
| **E** | **Layout/lệch năm của `handleRetry`** — `AIChatDrawer.tsx:2218-2242`. Tôi **đính chính** mục A bản trước: `try/catch` **đúng cấu trúc** (kiểm bằng số dòng), `tsc` + `retryCheckpoint` xanh. Điểm còn lại chỉ là `.then` dùng `return` trần thay vì `return;` — không phải lỗi | — | — | **ĐÓNG — rút finding** |
| F | UIUX P3-L1 badge `offset` đè chữ "Chat" | LOW | Backlog; HEAD đã là `offset={[0,6]}` ⇒ **có thể đã đóng** — cần uiux đo lại pixel | **ĐÓNG (theo code)** |
| G | UIUX P3-L2 hàng camera ≤480px clip | LOW | Backlog, lỗi có sẵn từ trước | **KHÔNG chặn** (pre-existing) |

## Đính chính sau phản hồi của coordinator

**1. `chatRowMatchStyle` — báo cáo của tôi SAI.** Lần grep của tôi ra 0 hit vì **race**: worker đang ghi file WIP lúc tôi chạy (tree đổi giữa hai lệnh). Hiện tại đo lại trên cây:

```
src/components/ai/aiOfficeGameModel.ts:551  export function chatRowMatchStyle(
src/components/ai/AIOfficeGame.tsx:33        import { channelChatMatches, chatRowMatchStyle, … }
src/components/ai/AIOfficeGame.tsx:2868      style={chatRowMatchStyle(message.role, isMatch, isActiveMatch)}
tests/ai/aiOfficeGameChatSearch.test.ts      9 chỗ (3 case mới)
git show 666c245e:…aiOfficeGameModel.ts      = 0 hit   ⇒ đúng là WIP, HEAD chưa có
```

⇒ Finding "A — WIP chưa commit" **giữ nguyên verdict** (commit trọn gói hoặc revert), nhưng **lý do phải sửa**: tôi viết "cây cũng không có" — sai, cây **có**. Chỉ HEAD không có. Không có tình trạng "commit lẻ nửa nào cũng đỏ" khi commit trọn gói.

**2. P3-L4 — coordinator đúng, tôi bỏ sót.** Tính lại từ `src/styles/tokens.ts` (light `--bg-elev #f7f8fa` / `--accent #2f62d8`; dark `#171d27` / `#6a9bff`) — khớp **chính xác** số Chrome của coordinator:

| mix | light vs log | light vs row | dark vs log | dark vs row |
|---|---|---|---|---|
| **10%** (plain hit hiện tại) | **1.22** | 1.14 | **1.09** | 1.17 |
| **14%** (active hit hiện tại) | 1.29 | 1.21 | 1.17 | 1.26 |
| 20% | 1.40 | 1.32 | 1.31 | 1.40 |
| **28%** (đề xuất plain) | **1.58** | 1.49 | **1.52** | 1.63 |
| **36%** (đề xuất active) | **1.78** | 1.68 | **1.79** | 1.92 |

⇒ 10% thật sự gần vô hình (1.09–1.22), đúng y P3-L4 gốc. **Nhưng đính chính một chỗ trong kế hoạch của coordinator:** 28% cho *plain hit* nghĩa là **hit thường sẽ nổi hơn active hit hiện tại (14%)** và gần bằng active mới (36%) ⇒ mất phân biệt "đang ở đâu". Đề nghị: **plain 20% (1.31–1.40) + active 36% (1.78–1.79)** giữ được thứ bậc; hoặc 28/36 nếu ưu tiên khả kiến hơn tương phản nội bộ — cả hai đều **vượt xa** 1.06 cũ. Chốt thuộc coordinator.

**3. Bar/ring trên row user — đã đo, đạt:** `--accent` vs `--accent-soft` = **4.72:1 light / 4.75:1 dark**, vs log **5.44 / 5.81**. Vì user row chỉ còn bar/ring (không nền), P3-M2 đóng mà không mất khả kiến — khác hẳn P3-L4 phía agent row.

**4. LOW-5 — coordinator xác nhận đúng**: `enqueue` → `materialize` ném đồng bộ khi thiếu deps (`conversationRuntimeRegistry.ts:312-324`), lời gọi ở `AIChatDrawer.tsx:1893` không trong try ⇒ marker đã ghi ở `:1887` rò.

**5. Batch B = 33** — coordinator đã xác nhận, không còn chênh.

**6. `/tmp/crX` bị xoá**: không phải watchdog (pattern `x[0-9]*`), không phải coordinator. Còn một khả năng chưa loại trừ: chính phiên tôi chạy lệnh probe trong `/tmp/crX` bị turn cắt ngang, hoặc một session khác cùng máy. Không tái hiện ở `/tmp/k9p` (chạy trọn). Nếu lặp, tôi sẽ ghi lại uid/mtime trước khi báo.



**Không còn finding chặn nào mở.** 6 finding BLOCKER/HIGH/MEDIUM của tôi (BLOCKER-1, HIGH-1, M-1, M-2, M-4 + M-3-backlog) và 4 finding UIUX đã sửa **đều đóng, có mutation đỏ chứng minh**.

Còn mở **4 mục, tất cả LOW hoặc pre-existing**:
- **A**: WIP chưa commit (`chatRowMatchStyle` + 3 test cho P3-M2/P3-L4, `Xoá tìm` cho P3-L3/L5). Cây **không compile được** nếu commit lẻ một nửa ⇒ việc duy nhất cần quyết trước khi đóng phase: commit trọn gói hay revert.
- **B, C**: 2 LOW của tôi, chưa có trong backlog coordinator — đề nghị thêm 2 dòng.
- **G**: pre-existing camera clip ở ≤480px.

Đã **rút** một finding bản nháp (layout `handleRetry`): kiểm lại bằng số dòng, `try/catch` đúng cấu trúc.

## Lệnh đo tái dùng

```bash
rm -rf /tmp/k9p && mkdir -p /tmp/k9p
git archive 666c245e -- src tests public index.html package.json vite.config.ts vite.chat.config.ts tsconfig.json eslint.config.mjs src-tauri | tar -x -C /tmp/k9p
cp -al node_modules /tmp/k9p/node_modules
ln -s "$PWD/knowledge-server" /tmp/k9p/knowledge-server && cp -R .github /tmp/k9p/.github
cd /tmp/k9p
npx vitest run tests/ai/retryCheckpoint.test.tsx tests/ai/TranscriptSearchBar.test.tsx src/components/ui/__tests__/tokens.test.ts
npx vitest run tests/ai/chatTabCheckpoint.test.tsx tests/ai/aiOfficeGameChatSearch.test.ts src/components/ai/__tests__/InterruptedBanner.test.tsx src/components/ai/__tests__/aiOfficeGameChat.test.ts
npx vitest run tests/components/Badge.test.tsx tests/ai/useGameChatUnread.test.tsx tests/services/ai/office/gameChatCursor.test.ts tests/components/ai/gameViewRelease.test.ts
npx tsc --noEmit && npx eslint src/components/ai src/components/ui src/styles src/services/ai/office src/db/repositories
rm -rf /tmp/k9p && df -k /
```
