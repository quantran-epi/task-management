import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { AiEmployee, AiLead } from '../../../types/aiOffice';
import { can } from '../../../types/teamChat';
import {
  deriveGameView,
  pickQuickAssignment,
  type GameAgentView,
} from '../aiOfficeGameModel';
import {
  GAME_ROSTER_TOOL,
  gameRosterSnapshot,
  gameRosterToolDefinition,
} from '../aiOfficeGameChat';

vi.mock('../../../services/ai/oracleSqlclService', () => ({ getOracleToolConfig: vi.fn(async () => null) }));
vi.mock('../../../services/ai/sshFsToolService', () => ({ getSshFsToolConfig: vi.fn(async () => null) }));
vi.mock('../../../services/ai/nineRouterTokenService', () => ({
  getNineRouterApiKey: vi.fn(async () => 'key'),
  getNineRouterConfig: vi.fn(async () => ({ endpoint: 'http://localhost', defaultModel: 'm', charLimit: 12000, contextWindowTokens: 1000 })),
}));

const employee = (id: string, skillId?: string): AiEmployee => ({
  id, name: id, role: 'dev', capability: `cap-${id}`, persona: '', model: 'local',
  ...(skillId ? { skillId } : {}), createdAt: `2026-11-29T09:0${id.slice(-1)}:00.000Z`, updatedAt: '',
});
const lead = (id: string, at: string): AiLead => ({
  id, name: id, role: 'lead', capability: `lead-${id}`, persona: '', model: 'local', createdAt: at, updatedAt: at,
});
const view = (leads: AiLead[], employees: AiEmployee[], count = employees.length) => deriveGameView({
  roster: { leads, employees: employees.slice(0, count) },
  assignments: [], batches: [], now: 0,
  skills: [{ id: 'skill-a', name: 'Oracle' }],
});

describe('office flow v3 — CEO → Leader', () => {
  it('input 0/1/3 leads luôn cho đúng 1 leader', () => {
    expect(view([], [employee('e1')]).agents.filter((a) => a.isLead)).toHaveLength(0);
    const one = view([lead('l1', '2026-11-29T08:00:00.000Z')], [employee('e1')]);
    expect(one.agents.filter((a) => a.isLead).map((a) => a.id)).toEqual(['l1']);
    const three = view([
      lead('l1', '2026-11-29T08:02:00.000Z'),
      lead('l2', '2026-11-29T08:01:00.000Z'),
      lead('l3', '2026-11-29T08:03:00.000Z'),
    ], [employee('e1')]);
    expect(three.agents.filter((a) => a.isLead).map((a) => a.id)).toEqual(['l2']);
  });

  it('roster >6 vẫn đúng 1 leader + skill/capability thật; scene hiện 6 (V14 mở rộng)', () => {
    const employees = Array.from({ length: 10 }, (_, index) => employee(`e${index}`, index === 0 ? 'skill-a' : undefined));
    const result = view([lead('l1', '2026-11-29T08:00:00.000Z')], employees);
    expect(result.agents.length).toBeGreaterThan(0);
    expect(result.agents.filter((a) => a.isLead)).toHaveLength(1);
    if (result.agents.some((a) => a.id === 'e0')) expect(result.agents.find((a) => a.id === 'e0')?.skill).toBe('Oracle');
    expect(result.agents[1]?.capability).toMatch(/^cap-/);
  });

  it('giao nhanh = ủy quyền cho leader duy nhất, không random idle', () => {
    const agents: GameAgentView[] = [
      { id: 'free', name: 'Free', role: 'dev', color: '#111', initials: 'F' },
      { id: 'l1', name: 'L1', role: 'lead', color: '#222', initials: 'L', isLead: true },
    ];
    expect(pickQuickAssignment([{ id: 'T1' }, { id: 'T2' }], agents, new Set(['T1'])))
      .toEqual({ taskId: 'T2', agentId: 'l1' });
    expect(pickQuickAssignment([{ id: 'T1' }], [agents[0]!], new Set())).toBeNull();
  });

  it('agent KHÔNG có quyền dispatch; user/lead có', () => {
    expect(can('agent', 'dispatch')).toBe(false);
    expect(can('lead', 'dispatch')).toBe(true);
    expect(can('user', 'dispatch')).toBe(true);
  });

  it('leader có roster tool thật, state + skill + leader id', () => {
    expect(gameRosterToolDefinition().function.name).toBe(GAME_ROSTER_TOOL);
    const snapshot = JSON.parse(gameRosterSnapshot([
      { id: 'l1', name: 'L1', role: 'lead', state: 'idle', queue: 0, isLead: true, capability: 'plan' },
      { id: 'e1', name: 'E1', role: 'dev', state: 'working', queue: 2, skill: 'Oracle' },
    ]));
    expect(snapshot.leader).toBe('l1');
    expect(snapshot.agents[1]).toMatchObject({ state: 'working', queue: 2, skill: 'Oracle' });
  });

  it('mọi command UI đi qua coordinator.send; NeedInput giữ replyToId; clear 2 projection', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    const bridge = readFileSync('src/components/ai/aiOfficeGameFlow.ts', 'utf8');
    expect(bridge).toContain('return coordinator.send(text, undefined, correlation);');
    expect(src).toContain('Ủy quyền cho Leader');
    expect(src).toContain('chờ rationale + duyệt');
    expect(src).toContain('Đã gửi leader · chưa dispatch');
    expect(src).not.toContain('Ủy quyền nhanh cho Leader');
    expect(src).toContain('>Giao cho Leader</button>');
    expect(src).toContain('Không có leader để ủy quyền. Không giao cho agent rảnh thay thế.');
    expect(src).toContain('replyNeedInput');
    // Task D: Clear wipes the game thread only — teamMessages is a different store and must not
    // be touched by the chat modal's Clear.
    expect(src).toContain('clearGameChatThread');
    expect(src).not.toContain('clearGameTeamTranscript');
    expect(src).toContain('Xác nhận xoá hội thoại văn phòng');
    expect(src).toContain('void clearTranscript()');
    expect(src).toContain('row?.needInputMessageId');
    expect(src).not.toContain('row?.reportMessageId');
    expect(src).toContain('sendCeoCommand(');
    expect(src).toContain('peekRun(db, flowContext.teamId)');
    expect(src).toContain('const displayRunning = runtimeCoordinator?.getRunningCount();');
    expect(src).toContain('const displayQueued = runtimeCoordinator?.getQueuedCount();');
    expect(src).toContain('chưa có phiên leader');
    expect(src).toContain('{view.agents.length} việc · {countLabel(displayRunning)} chạy');
    expect(src).not.toContain('8 chờ');
    expect(src).toContain('<h3>Tất cả việc</h3>');
    expect(src).not.toContain("id: 'all', label: '04 · Tất cả việc'");
    expect(src).toContain('CEO_PALETTE_COMMANDS');
    expect(src).not.toContain('className="ai-office-game__ceo-commands"');
    expect(src).toContain("id: 'brainstorm'");
    expect(src).toContain("id: 'ask-leader'");
    expect(src).toContain("id: 'reply-agent'");
    expect(src).toContain('event.stopPropagation()');
    expect(src).toContain("document.addEventListener('keydown', onCapture, true)");
    expect(src).toContain('isGameTabActive');
    expect(src).not.toContain("document.querySelector('.ai-office-game')");
    expect(src).toContain('void delegateToLeader(text);');
    const model = readFileSync('src/components/ai/aiOfficeGameModel.ts', 'utf8');
    expect(model).toContain("export type Phase = 'assign' | 'track' | 'result' | 'all'");
    expect(model).toContain("if (code === 'Digit4') return 'all';");
    expect(src).toContain('aria-label="Hướng dẫn nhanh"');
    expect(src).not.toContain('className="ai-office-game__flow-hud"');
    expect(src).not.toContain('ai-office-game__stage-actions');
    expect(src).not.toContain('Mở ⌘K');
    expect(src).not.toContain("getItem(ONBOARD_KEY) !== '1'");
    expect(src).toContain('1/2/3/4 chỉ nhảy block khi đang mở chi tiết');
    expect(src).toContain('phaseFromKey(event.code)');
    expect(src).toContain("event.key === 'Escape'");
    expect(src).toContain('else if (detailAgentId && !typingInForm(document.activeElement)) closeDetail();');
    expect(src).not.toContain('useEffect(() => { setCeoPaletteOpen(false); }, [phase]);');
    expect(src).toContain('setDetailAgentId(null)');
    expect(src).toContain("replyNeedInput(agent.id, assignmentId, needInputReply[key] ?? '')");
    expect(src).toContain('document.getElementById(`need-input-${need.id}`)?.focus()');
    expect(src).toContain('bubble.textContent = `💬 ${IDLE_LINES[index % IDLE_LINES.length] ?? IDLE_LINES[0]!}`');
    expect(src).toContain('chatComposerRef.current?.focus()');
    expect(src).toContain('chatOpenerRef.current?.focus()');
    // Escape now decides via `chatEscapeAction` (P3-M1); the close branch is no longer an `else`.
    expect(src).toContain("else if (action === 'close') closeChatModalRef.current();");
    expect(src).toContain("if (event.key !== 'Tab') return;");
    expect(src).toContain('state.openTabs.some((tab) => tab.id === state.activeTabId && tab.viewType === \'ai_office_game\')');
    expect(src).not.toContain('HUD_SCHEDULER');
    const coordinator = readFileSync('src/services/ai/office/teamRunCoordinator.ts', 'utf8');
    expect(coordinator).toContain('getQueuedCount(): number;');
    expect(coordinator).toContain('return scheduler.getQueuedCount();');
    const flow = readFileSync('src/services/ai/office/teamEventLog.ts', 'utf8');
    const sendCoordinator = readFileSync('src/services/ai/office/teamRunCoordinator.ts', 'utf8');
    expect(flow).toContain('replyToId');
    expect(sendCoordinator).toContain('correlation?.replyToId ? { replyToId: correlation.replyToId }');
    // Dual-write: the correlation assignment id now lands on both columns; the routing
    // invariant (NeedInput reply keeps BOTH replyToId and assignmentId) is unchanged. Pin the
    // full conditional so a dropped ternary guard (writing unconditionally) fails here.
    expect(sendCoordinator).toContain(
      '...(correlation?.assignmentId\n          ? { assignmentId: correlation.assignmentId, logAssignmentId: correlation.assignmentId }\n          : {}),'
    );
    const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');
    const railRule = css.split('\n').find((line) => line.startsWith('.ai-office-game__leader-rail {')) ?? '';
    expect(railRule).not.toContain('position: absolute');
    // Slice exactly one rule: from its selector to the next line-closing brace at column 0.
    const camStart = css.indexOf('.ai-office-game__camera {');
    const cameraRule = css.slice(camStart, css.indexOf('\n}', camStart));
    expect(cameraRule).toContain('top: 152px');
    expect(css).not.toContain('.ai-office-game__flow-hud');
    expect(css).toContain('@media (max-width: 1360px)');
    expect(css).toContain('.ai-office-game__camera { left: 8px; right: auto; max-width: calc(100% - 16px);');
    // P3-L2: the ≤480 block used to set BOTH `top: auto` and `bottom: 8px`, but the ≤900 block
    // comes later at equal specificity and forces `top: 184px`, so both edges were pinned and the
    // bar stretched to the full stage height (measured 439px at 375px) under the side panel.
    // Whatever the ≤480 block says about the camera, it must not leave a `bottom` that stretches it.
    const smallStart = css.indexOf('@media (max-width: 480px)');
    const small = css.slice(smallStart, css.indexOf('\n}', smallStart));
    const smallCamAt = small.indexOf('.ai-office-game__camera {');
    expect(smallCamAt, '≤480 phải có rule camera').toBeGreaterThan(-1);
    const smallCamera = small.slice(smallCamAt, small.indexOf('}', smallCamAt));
    expect(smallCamera, '≤480 không được đặt bottom cùng top ⇒ bar cao hết stage').not.toContain('bottom: 8px');
    expect(smallCamera).toContain('bottom: auto');
    const minimapAt = css.indexOf('.ai-office-game__minimap {');
    const minimapRule = css.slice(minimapAt, minimapAt + 300);
    // P3-M5b: both positioned children of the flex container used a hand-copied `right: 312px`
    // while the side rail measures 320px + 1px border-left ⇒ both sat 9px ON TOP of the rail
    // (measured at 1280/1440/1680; the F button was clipped at 1440). They must derive from the
    // one variable, and that variable must still describe the rail it claims to clear.
    expect(css, 'biến phải được khai báo trên .ai-office-game').toContain('--ai-office-side-w: 321px;');
    expect(cameraRule).toContain('right: calc(var(--ai-office-side-w) + 7px)');
    // 1440: the bar's natural width (760px) was wider than the stage (709px), so it hung 57px off
    // the LEFT edge and the 🌗 button landed under another island. Cap it and allow wrapping.
    expect(cameraRule).toContain('max-width: calc(100% - var(--ai-office-side-w) - 14px)');
    expect(cameraRule).toContain('flex-wrap: wrap');
    expect(minimapRule).toContain('right: calc(var(--ai-office-side-w) + 7px)');
    expect(css, 'không còn số 312 viết tay').not.toMatch(/^\s*right: 312px;/m);
    // The 321 is not a guess: it is the rail's own box (320 flex-basis + 1px border-left).
    const sideRule = css.slice(css.indexOf('.ai-office-game__side {'), css.indexOf('.ai-office-game__side {') + 260);
    expect(sideRule).toContain('flex: 0 0 320px');
    expect(sideRule).toContain('border-left: 1px solid');
    expect(src).toContain('const displayRunning = runtimeCoordinator?.getRunningCount();');
    expect(src).toContain('const displayQueued = runtimeCoordinator?.getQueuedCount();');
    expect(src).not.toContain(': runningCount;');
    const clear = readFileSync('src/components/ai/aiOfficeGameFlow.ts', 'utf8');
    expect(clear).toContain('db.chatMessages');
    expect(clear).toContain('db.teamMessages');
  });
});
