---
phase: 261129-1fd
plan: 01
status: complete
subsystem: landing
tags: [landing, copy, ai-assistant, light-dark]
commit: 1528821c
---

# Quick Task 261129-1fd: Sửa copy landing — xưng "bạn", bỏ "sếp"

Landing `landing/index.html` được gọt copy theo góp ý: toàn bộ chỗ xưng người đọc là "sếp" đổi sang cách nói tự nhiên với "bạn"; headline, feature card, privacy và download dùng product copy tiếng Anh tự nhiên, chuyên nghiệp, vẫn bám đúng tính năng thật đã trace ở commit `82bb0c47`. Không bịa feature, không đổi cấu trúc HTML/CSS/JS, href, id hay token màu.

## Files changed
- `landing/index.html` — 23 insertions, 23 deletions (chỉ chữ).

Commit: `1528821c` — `docs(landing): use natural product copy, remove sếp`. Chỉ `landing/index.html`, KHÔNG push, KHÔNG commit docs artifacts.

## Changes
- `<title>` + meta description: "TaskMate — Plan what fits. Let AI handle the rest." và mô tả local-first Tauri workbench, encrypted backup.
- Hero h1/body, features header, 6 feature card, privacy, download: viết lại tự nhiên; reader address dùng "bạn"/"your"; giữ nguyên các feature thật: AI Assistant tool catalog, CR + milestoneId, Item Insight, Capacity Planner/Analytics, Docs/Mermaid/knowledge search, SSH read, Telegram Bot, AES-GCM/PBKDF2 backup.
- Giữ nhãn UI tiếng Việt thật (nav, mock workbench tabs, privacy bullets, CTA) và `lang="vi"`; `<html lang="vi">` không đổi.
- Zero "sếp" kể cả title/meta/aria/data/text/JS string.

## Verification notes
- `grep -c 'sếp' landing/index.html` = 0; anchor `releases/latest` = 4, `AES-GCM|PBKDF2` = 2, `Telegram Bot` = 1.
- `git diff -- landing/index.html` self-review: chỉ chữ đổi; CSS/JS/href/id/svg giữ nguyên; `src/` không đụng.
- Playwright + Chrome thật (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`), `file://` landing, full-page; 1280 light, 1280 dark (clear `tm-landing-theme`), 375 light.
- inspect `document.documentElement.outerHTML`: `sepInDom:false` ở cả 3 viewport; `overflow:0`; `errors=[]`; dark bg `rgb(17, 21, 29)`, light bg `rgb(233, 234, 238)`.
- Review thị giác 3 PNG qua Read tool: chữ đọc được, mock AI/workbench sát UI thật, không overflow ngang.
- Không add PNG vào git; ảnh chỉ để verify và báo path cho session điều phối.

## Screenshot paths (absolute)
- `/Users/tranducquan/Working/Personal/task-management/.planning/quick/261129-1fd-s-a-copy-landing-d-ng-b-n-b-s-p-copy-ti-ng-anh-chuy-n-nghi-p/landing-light-1280.png`
- `/Users/tranducquan/Working/Personal/task-management/.planning/quick/261129-1fd-s-a-copy-landing-d-ng-b-n-b-s-p-copy-ti-ng-anh-chuy-n-nghi-p/landing-dark-1280.png`
- `/Users/tranducquan/Working/Personal/task-management/.planning/quick/261129-1fd-s-a-copy-landing-d-ng-b-n-b-s-p-copy-ti-ng-anh-chuy-n-nghi-p/landing-light-375.png`

## Self-Check: PASSED
- `landing/index.html` sạch trong working tree, HEAD = `1528821c` trên `pre-v1.6-baseline`.
- 3 PNG tồn tại, không nằm trong commit code.
- Không push.
