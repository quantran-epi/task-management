import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');

describe('right panel chốt sketch 023 — list + detail tối giản', () => {
  it('aside list: header Việc + chip đếm, một nút Giao, row 56px có avatar/tag chữ', () => {
    expect(src).toContain('<span className="ai-office-game__side-title">Việc</span>');
    expect(src).toContain('{countLabel(displayRunning)} chạy · {countLabel(displayQueued)} chờ');
    expect((src.match(/>Giao cho Leader<\/button>/g) ?? []).length).toBe(1);
    expect(src).toContain('disabled={delegating || !flowContext.leaderId || queuedTasks.length === 0}');
    expect(src).toContain('title="chờ rationale + duyệt"');
    expect(src).toContain('aria-describedby="delegate-guard"\n                    disabled=');
    expect(src).toContain('<ul className="ai-office-game__agent-list" role="list" aria-label="Việc của CEO">');
    expect(src).toContain('style={{ background: agent.color }} aria-hidden="true">{agent.initials}');
    expect(src).toContain("const tag = active?.needInputMessageId ? 'Cần input' : active ? 'Đang chạy' : 'Rảnh';");
    expect(src).toContain("tag === 'Cần input' ? 'need' : tag === 'Đang chạy' ? 'work' : 'idle'");
    expect(css).toContain('.ai-office-game__agent-row {');
    expect(css).toContain('height: 56px;');
    expect(css).toContain('.ai-office-game__avatar { width: 32px; height: 32px;');
  });

  it('detail nằm trong cùng aside, 4 block, Esc/back trả focus row; 1/2/3/4 nhảy block', () => {
    expect(src).toContain('const [detailAgentId, setDetailAgentId] = useState<string | null>(null);');
    expect(src).toContain('{detailAgent ? (() => {');
    expect(src).toContain('role="region" aria-label={`Chi tiết ${agent.name}`}');
    for (const heading of ['<h3>Đang chạy</h3>', '<h3>Kết quả</h3>', '<h3>Tất cả việc</h3>', '<h3>Lịch sử hội thoại tạm thời</h3>']) {
      expect(src).toContain(heading);
    }
    const detail = src.slice(src.indexOf('<div className="ai-office-game__detail" role="region"'), src.indexOf('      </aside>'));
    expect(detail).not.toContain('ai-office-game__asg');
    expect(detail).not.toContain('need-input-');
    expect(src).toContain('<h2 className="ai-office-game__detail-heading" tabIndex={-1} ref={detailHeadingRef}>');
    expect(src).toContain('if (!detailAgentPresent) { setDetailAgentId(null); return; }');
    expect(src).toContain('else if (detailAgentId && !typingInForm(document.activeElement)) closeDetail();');
    expect(src).toContain('setDetailAgentId(null);');
    expect(src).toContain('rowRefs.current[id]?.focus()');
    expect(src).toContain('detailBlockRefs.current[DETAIL_BLOCK_BY_KEY[');
    expect(src).not.toContain('setPhase(');
  });

  it('approval/plan + NeedInput + assignment composer chuyển vào hội thoại, không còn clutter stage', () => {
    expect(src).toContain('resolveApproval(false, entry.agentId)');
    expect(src).toContain('resolveApproval(true, entry.agentId)');
    expect(src).toContain('resolvePlan(false)');
    expect(src).toContain('resolvePlan(true)');
    expect(src).toContain('coordinatorApprovals.map((entry) => (');
    expect(src).toContain('className="ai-office-game__needinput-row"');
    expect(src).toContain('Gửi phản hồi có replyToId tới đúng assignment đang hỏi.');
    expect(src).toContain('if (needInputSendingRef.current) return;');
    expect(src).toContain('active.id.startsWith(\'need-input-\')');
    expect(src).toContain("replyNeedInput(agent.id, assignmentId, needInputReply[key] ?? '')");
    expect(src).toContain('<details className="ai-office-game__chat-utils" aria-label="Hướng dẫn nhanh">');
    expect(src).toContain('>Tạo assignment</button>');
    expect(src).toContain('void clearTranscript()');
    expect(src).toContain('Xác nhận xoá');
    expect(src).not.toContain('className="ai-office-game__flow-hud"');
    expect(src).not.toContain('ai-office-game__stage-actions');
    expect(src).not.toContain('ai-office-game__flow-chip');
    expect(src).not.toContain('Mở ⌘K');
    expect(src).not.toContain('ai-office-game__leader-rail');
    expect(src).not.toContain('ai-office-game__footnote');
    expect(src).not.toContain('ai-office-game__roster-filter');
    expect(src).not.toContain('ai-office-game__phases');
    expect(src).not.toContain('showOnboard');
  });

  it('CSS token 320px, row/control 32/56, radius 8 và focus-visible 2px', () => {
    expect(css).toContain('.ai-office-game__side {\n  position: relative;\n  z-index: 6;\n  flex: 0 0 320px;\n  width: 320px;');
    expect(css).toContain('border-radius: 8px;');
    expect(css).toContain('outline: 2px solid var(--accent, #4668d8); outline-offset: 2px;');
    expect(css).toContain("ai-office-game[data-theme='dark']");
    expect(css).not.toContain('__flow-hud');
    expect(css).not.toContain('__flow-chip');
    expect(css).not.toContain('__onboard');
  });

  it('responsive 900/480: aside dưới stage max-height 45%, 375 full width + stage 200px', () => {
    expect(css).toContain('@media (max-width: 900px)');
    expect(css).toContain('max-height: 45%;');
    expect(css).toContain('.ai-office-game__agent-list { overflow-y: auto; min-height: 0; }');
    expect(css).toContain('@media (max-width: 480px)');
    expect(css).toContain('.ai-office-game__stage { min-height: 200px; flex: 1 1 45%; }');
    expect(css).toContain('.ai-office-game__side { flex: 1 1 auto; width: 100%; max-height: none; min-width: 0; }');
    expect(css).not.toContain('__side:has(.ai-office-game__asg)');
    expect(css).not.toContain('__clear-transcript');
  });
});
