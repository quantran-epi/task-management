# Verify focus ring — `3c36f88b`

Ngày: 2026-12-02 · Rev **`3c36f88b`** (file mới `src/components/ai/chatTabBar.css`, class
`ai-chat-tab-bar` trên tablist). Export sạch `git archive 3c36f88b` → `/tmp/u6`, build
`/tmp/u6-dist`. Chrome thật, DSR 2. Ảnh: `phase3-uat/post-gate/p-x21-*`, `q-x19*`, `i-x20b-*`.

## Verdict: **2/3 ĐẠT — mục 1 TRƯỢT**. Rule mới **không ăn trên `[role='tab']`**.

| # | mục | kết quả |
|---|---|---|
| 1 | Focus tab inactive bằng bàn phím → outline 2px accent | **TRƯỢT** — `outline: none 3px` ở cả light và dark; ảnh không có viền |
| 2 | Focus nút bỏ dấu → outline | **ĐẠT** — `solid 2px rgb(47,98,216)` light / `rgb(106,155,255)` dark, offset 2px |
| 3 | Click chuột vào tab → không outline | **ĐẠT** — `:focus-visible false`, `outline: none` |

## Gốc của mục 1: inline style thắng class

`ChatTabBar.tsx:238` đặt inline `outline: 'none'` trên mỗi tab. Inline style **luôn thắng**
rule author stylesheet bất kể specificity — nên `.ai-chat-tab-bar [role="tab"]:focus-visible`
khớp selector (`matchesRule: true`, `:focus-visible: true`) nhưng giá trị computed vẫn
`outline: none`.

Bằng chứng (probe `p3x20`):

| thử | computed outline |
|---|---|
| rule shipped, inline `outline:none` còn | `none 3px` ❌ |
| thêm `!important` (test) | `solid 2px rgb(255,0,0)` — rule đúng, chỉ bị inline đè |
| rule shipped, **bỏ** inline `outline` | `solid 2px rgb(47,98,216)`, offset 2px ✅ |

⇒ Rule viết đúng, scope đúng (`--accent` resolve được), chỉ thiếu một bước: **bỏ `outline: none`
khỏi inline style** của tab (giữ trong CSS nếu cần, nhưng không dùng inline).

Vì sao nút bỏ dấu ĐẠT: style của nó không khai `outline` ⇒ rule `... [role='tab'] button:focus-visible`
áp được.

## Số đo chi tiết

```
light  tab-B keyboard : fv=true, outline "none 3px rgb(95,98,105)", offset 2px
light  dismiss focus  : fv=true, outline "solid 2px rgb(47,98,216)", offset 2px
light  mouse tab A    : fv=false, outline "none"
dark   tab-B keyboard : fv=true, outline "none 3px rgb(154,168,189)", offset 2px
dark   dismiss focus  : fv=true, outline "solid 2px rgb(106,155,255)", offset 2px
dark   mouse tab A    : fv=false, outline "none"
```

Click chuột vào nút bỏ dấu: marker mất, focus về `chat-tab-tab-A`, không nhảy tab.

## Đề nghị sửa (1 dòng)

Bỏ `outline: 'none'` khỏi object style inline của tab (dòng 238). Nếu muốn giữ "không viền khi
chuột": chuyển sang CSS — `.ai-chat-tab-bar [role='tab'] { outline: none }` **đặt trước**, rồi
`:focus-visible { outline: 2px solid … }` sau; cùng specificity, rule sau thắng, và
`:focus-visible` vẫn chỉ khớp với bàn phím.

Sau khi sửa cần đo lại đúng mục 1 (và mục 3 để chắc mouse vẫn không viền).
