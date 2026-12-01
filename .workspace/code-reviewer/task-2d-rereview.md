# REVIEW — Task 2 Task D vòng 4: `c8497be8` (PAN retry + fixture thật)

Commit rà: **`c8497be8`** (test-only trên `bf5a344e`). Chain đầy đủ: `595859eb` → `ca5f07df` → `17169832` → **`bf5a344e`** (fix scanner) → **`c8497be8`** (fixture).
Reviewer: code-reviewer — không sửa code.
Đo trên export path-scoped `git archive c8497be8` → `/tmp/rev-g` (symlink `node_modules`). Mutation áp trên export, khôi phục bằng `diff -q`. Export đã `rm -rf`.
**Đĩa cuối review: 5.3Gi trống / 228Gi (98%)** — trên ngưỡng 5GB.

## Verdict

**0 BLOCKER / 0 HIGH / 0 MEDIUM. 2 LOW (1 mới, 1 đã-biết).**

PAN retry đóng đúng lỗ hổng, test âm lần này **thật** (mutation chứng minh), 2 LOW trước đã đóng. Còn 1 hố **có từ trước wave** (PAN dính liền chữ số, không separator — không sửa được bằng retry), và 1 hố **pre-existing** team/office bypass DLP (Task 3), đã annotate tại chỗ, **không phải regression của wave**.

## 1. Retry không gây over-mask — ĐẠT, có răng

Mutation trên export: `digitsOnly.length > 13` → `> 13 && false` (tắt retry) ⇒ `still masks the PAN when a stray digit precedes it` + `masks "v1 <PAN>"` **FAIL** ✔ (2 failed | 16 passed).

Mutation ngược chiều: `if (isValidLuhn(digitsOnly) || digitsOnly.length > 13)` (mask mọi run dài, bỏ Luhn) ⇒ **4 fail**, trong đó `does not over-mask: a long digit run with no Luhn-valid window stays untouched` đỏ ✔. Thêm assert `maskChatText(...) === 'mã <bad> x'` byte-identical bắt đúng chiều over-mask, không chỉ `scanField().length === 0`.

## 2. Không mất ký tự — ĐẠT

Đo trên cây commit:

| Input | `maskChatText` |
|---|---|
| `số thẻ 1 4111111111111111` | `số thẻ 1 411111••••••1111` ✔ giữ `"số thẻ 1 "` |
| `v1 4111111111111111` | `v1 411111••••••1111` ✔ |
| `a1 4111111111111111` | `a1 411111••••••1111` ✔ |
| `mã 12 4111111111111111 x` | mask đúng `PAN@6-22` ✔ |
| `mã 1  4111111111111111 x` (2 space) | mask `PAN@6-22` ✔ |
| `mã 1-4111111111111111 x` | mask `PAN@5-21` ✔ |

## 3. Không lặp vô hạn — ĐẠT

`PAN_CANDIDATE_REGEX.lastIndex = match.index + 1`, và `match.index >= lastIndex` trước đó ⇒ luôn tiến ít nhất 1. Mutation `match.index` (bỏ `+1`) ⇒ vitest **treo**, không kết thúc trong 25s (đo bằng `perl alarm`, rc=142) ⇒ đúng là hình dạng lỗi mà test phải bắt, nhưng **không có test shipped nào chạy được dưới mutation đó** — xem LOW-1.

`'1'.repeat(400)`: 0 finding, 0ms. `scanField('mã 14111111111111113 x')` 1ms.

## 4. Fixture mới — ĐẠT (đây là điểm tôi đòi)

Đo độc lập bằng script Luhn riêng trên **mọi cửa sổ 13–19 chữ số ở mọi offset không-dính-digit**:

| Fixture | Cửa sổ Luhn-pass reachable |
|---|---|
| `14111111111111113` | **none** ✔ |
| `4111111111110000` | **none** ✔ |
| `1411111111111` | **none** ✔ |
| ~~`14111111111111111`~~ (cũ) | `start=1 len=16 = 4111111111111111` ⇒ dùng lại sẽ chứng minh sai |
| ~~`4111111111111112`~~ (cũ) | `start=3 len=13 = 1111111111112` ⇒ sai |

Comment trong test ghi đích danh 2 fixture cũ và tiêu chí; đây là thứ đáng giữ. Coordinator đo lại khớp từng chữ.

## LOW-1 (mới): test không khoá "không chạy lại từ `match.index` không +1"

Mutation `match.index` thay `match.index + 1` ⇒ **suite treo vĩnh viễn** thay vì đỏ. `fileParallelism:false` + `testTimeout:15000` vẫn không cứu: vitest không preempt được vòng `while (exec)` đồng bộ. Không phải lỗi sản phẩm, nhưng nghĩa là nếu ai revert dòng `+1` thì CI treo chứ không báo. Đóng rẻ: 1 assert thời gian cận trên (`expect(Date.now()-t).toBeLessThan(50)`) quanh `scanField('mã 14111111111111113 x')`; dưới mutation đó vitest treo nên task-level timeout vẫn phải nổ — chấp nhận được, hoặc chuyển sang cận số vòng lặp. Không chặn push.

## LOW-2 (đã biết, không đóng được bằng retry): PAN dính liền chữ số, không separator

```
số thẻ 14111111111111111   → 0 findings   (chứa 4111111111111111 tại offset 7)
14111111111111111          → 0 findings
x1411111111111111          → 0 findings
```

Cơ chế: `PAN_CANDIDATE_REGEX` đòi `(?:^|[^\d])` **trước** và `(?=[^\d]|$)` **sau**; run 17 chữ số liền nhau không có điểm cắt 16 chữ số nào là ranh giới hợp lệ trong **một** lần match, và retry chỉ lùi **1** ký tự rồi regex lại nuốt cả run. Đây là hành vi regex gốc, không phải do `bf5a344e` gây ra.

Mức độ: một thẻ dán liền sau 1 chữ số (vd `số thẻ 1` viết không dấu cách) là kịch bản hẹp; có separator (`1 `, `1-`, `1  `) đều mask đúng. Ghi backlog, **không** chặn push.

**Cảnh báo cho người implement fix (số đo thật, 20 000 mẫu/độ dài):** Luhn mod 10 pass **~10%** cho *mọi* độ dài cửa sổ 13–19 (đo: 9.7–10.4%), **không phải ~0.5%**. Hệ quả nếu ai "trượt mọi cửa sổ Luhn": run ngẫu nhiên 16 số bị mask oan **64.5%**, 17 số **79.3%**, 18 số **88.9%**, 19 số **94.4%**, 20 số **97.2%**. Tức over-mask gần như chắc chắn với ID số thường — tệ hơn leak. Nếu làm thật: cần **IIN prefix** (4 Visa, 51–55/2221–2720 MC, 34/37 Amex, 6011/65 Discover, 35 JCB) bên cạnh Luhn mới đưa false positive về cỡ 1–2%; retry ≤2 lần bỏ digit đầu vẫn ~19% false positive, chưa đủ.

## 2 LOW trước đó — ĐÓNG

- **documentTitle 400**: case `leaves a max-length title without secrets exactly as long as it was` bắt mutation shared-max-300 ⇒ **FAIL** ✔ (1 failed | 17 passed).
- **mcpMetadata / scopeProof:null**: case `passes identity blocks through byte-identical` bắt mutation drop `mcpMetadata` khỏi spread ⇒ **FAIL** ✔ (1 failed | 17 passed).

## `conflicts[].conflictId` — SKIP, đã khoá (đồng ý coordinator)

Căn cứ: server sinh `sha256Hex(rawSeed).slice(0,32)` (`knowledge-server/src/retrieval/fusion.ts:659,685`); React key (`GroundedAnswerCard.tsx:444,454`); reverse map vào prompt synthesis (`groundedTurn.ts:1244` → `groundedSynthesis.ts:703,738`). Model không cite được `conflictId` ⇒ skip không mất grounding. Comment ghi "hash 32-hex server sinh, dùng làm key/mapping", **không** ghi "không rời client" — hiện comment đúng.

## Phạm vi wave: team/office bypass DLP — **không phải regression của wave**

Xác nhận tuyên bố của coordinator, có đo:

- `teamTranscriptRepo.ts` **5 site** `chatMessages.add ×4 + put ×1`, mỗi site có `// ponytail: Task 3 — team về một cửa ghi` (`:168, :235, :293, :421, :449`).
- Diff `e211f5c4..HEAD` trên file đó = **+5 dòng, toàn comment**. Không dòng logic nào đổi. Bypass có từ trước wave.
- `teamMessages.content` là raw text; `restoreBackup.ts:427` `add(targetDb.teamMessages, …)` và `teamMessages` nằm trong bảng backup (`:295`) ⇒ nội dung team đi vào backup dạng plaintext **kể từ trước wave**.
- Wave này đóng đúng phạm vi của nó: drawer + game đi qua `chatRepo.saveMessage` / `updateChatMessageGrounding` (có `sanitizeChatRow` + `sanitizeGrounding`). Structure test `chatDlp.structure.test.ts` **liệt kê tường minh** 5 site team trong `EXPECTED` và case `keeps free-text creation inside the two gated chatRepo functions` cưỡng chế mọi creator ngoài `chatRepo` phải có note `ponytail: Task 3` ⇒ bypass **không thể lặng lẽ thêm mới**.

Kết luận: **wave đóng DLP ở phạm vi drawer + game; team là Task 3, annotate tại chỗ, không phải regress của wave, không đổi phạm vi push.**

## Ghi nhận 3 backlog coordinator nêu — tôi kiểm nhanh

1. `routerVersion/promptVersion/modelId` + `mcpMetadata` + `modalityDiagnostics.*.reason` + `scope.routedScope.*` không mask: **đồng ý** metadata, không phải prose; `routedScope` luôn `null` ở mọi producer.
2. `scanOutboundUserText` stub `[]` chỉ dùng ở `publishOrchestrator.ts:94`: **đồng ý** publish path, không phải chat/backup path của wave.
3. Structure detector bỏ sót `add(targetDb.chatMessages, rows)` dạng table-là-argument (`restoreBackup.ts:391`): **đúng**. Detector quét `.chatMessages` (property) + `table('chatMessages')`; `add(targetDb.chatMessages, …)` khớp property nhưng window 160 cắt ở `;` không thấy mutator đứng **trước** argument ⇒ không bắt. Thực tế `restoreBackup.ts` vẫn được liệt kê qua `clear` site khác nên file không mất khỏi `EXPECTED`, nhưng một dạng `add(targetDb.chatMessages, …)` ở file **mới** sẽ lọt. Backlog đúng.

## Số đo

| Bộ | Kết quả |
|---|---|
| `dlpScanner` + `chatDlp` + `chatDlp.structure` trên `c8497be8` | **39/39** |
| Mutation tắt retry | 2 FAIL ✔ |
| Mutation bỏ Luhn cho run dài | 4 FAIL ✔ |
| Mutation `lastIndex = match.index` | treo (25s, rc=142) ✘ không test nào bắt |
| Mutation shared-max-300 | 1 FAIL ✔ (LOW cũ đóng) |
| Mutation drop `mcpMetadata` | 1 FAIL ✔ (LOW cũ đóng) |
| Fixture Luhn-reachability (script riêng) | 3/3 none ✔, 2 fixture cũ sai ✔ |
