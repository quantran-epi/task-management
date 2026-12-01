/**
 * Phase 3 U2 — history search with a REAL LLM, asserted at TOOL level (not UI).
 *
 * For each shell (drawer / game / team) a >3000-char thread is seeded with one detail placed
 * BEFORE a context boundary, so it cannot be in the turn's context window. The question asks
 * for that detail; we assert the model called the shell's history tool AND the persisted
 * answer carries the detail.
 *
 *   drawer/game -> search_chat_history | read_chat_turn   (registry tool events)
 *   team        -> search_team_history | read_team_turn   (coordinator agent steps)
 *
 * Guard first (required):
 *   Q5Y_MODEL=cc-high Q5Y_EXPECT_MODEL=deepseek-v4.1-flash node .workspace/automation-tester/scripts/gateway-check.mjs
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertApprovedModel, ENDPOINT, TOKEN, MODEL } from '../../261130-q5y-fix-to-n-b-finding-m-phase-2-task-1-unif/uat/lib.mjs';

assertApprovedModel();

const UDIR = dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:5173/task-management/';
const DETAIL = 'KHO-4471';
const QUESTION =
  'Chi tiết này nằm ở phần lịch sử cũ đã bị tóm tắt. Hãy tra cứu lịch sử hội thoại bằng công cụ, ' +
  'rồi cho biết lô đối soát tháng 12 dùng mã kho nào. Trả lời đúng mã kho.';
const DRAWER_TOOLS = ['search_chat_history', 'read_chat_turn'];
const TEAM_TOOLS = ['search_team_history', 'read_team_turn'];

const out = { model: MODEL, detail: DETAIL, shells: {} };

const filler = (i) =>
  `Trao đổi ${i}: nhóm đang rà soát quy trình đối soát đơn hàng, ghi nhận các bước kiểm tra số liệu, ` +
  `đối chiếu chứng từ và xử lý chênh lệch. Không có kết luận cuối cùng ở bước này, chỉ ghi chú lại các điểm cần theo dõi.`;

/**
 * Long thread (>3000 chars) in which the ONE detail sits pre-boundary, while the post-boundary
 * segment stays at or below the compaction floor (keepRecent 6 + 2) so auto-compaction never
 * rewrites the seed. Every shell therefore sees only the post-boundary tail in its context
 * window, and only a real tool lookup can surface the detail.
 */
function seedRows(threadId, now) {
  const rows = [];
  const at = (n) => new Date(now + n * 1000).toISOString();
  let n = 0;
  for (let i = 1; i <= 12; i += 1) {
    rows.push({ id: `seed-u-${i}`, threadId, role: 'user', content: filler(i) + ' ' + 'x'.repeat(220), createdAt: at(n++) });
    const detail = i === 4 ? ` Chi tiết đã chốt: lô đối soát tháng 12 dùng mã kho ${DETAIL}.` : '';
    rows.push({ id: `seed-a-${i}`, threadId, role: 'assistant', content: filler(i + 100) + detail + ' ' + 'y'.repeat(220), createdAt: at(n++) });
  }
  rows.push({
    id: 'seed-boundary',
    threadId,
    role: 'system',
    content: '### Tóm tắt ngữ cảnh trước đó (Compact Context)\nCác trao đổi cũ đã được tóm tắt; chi tiết cụ thể không còn trong ngữ cảnh hiện tại.',
    isContextBoundary: true,
    createdAt: at(n++),
  });
  for (let i = 13; i <= 16; i += 1) {
    rows.push({ id: `seed-u-${i}`, threadId, role: 'user', content: filler(i), createdAt: at(n++) });
    rows.push({ id: `seed-a-${i}`, threadId, role: 'assistant', content: filler(i + 100), createdAt: at(n++) });
  }
  return rows;
}

const rowsFor = (threadId, now) => seedRows(threadId, now);

async function newPage() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 950 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return { browser, context, page, pageErrors };
}

const dumpAnswer = (page, threadId) =>
  page.evaluate(
    (threadId) =>
      new Promise((resolve) => {
        const open = indexedDB.open('PersonalTaskPlannerDB');
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['chatMessages'], 'readonly');
          const out = [];
          tx.objectStore('chatMessages').openCursor().onsuccess = (e) => {
            const c = e.target.result;
            if (c) { if (c.value.threadId === threadId) out.push({ role: c.value.role, content: c.value.content, createdAt: c.value.createdAt }); c.continue(); }
          };
          tx.oncomplete = () => resolve(out);
        };
      }),
    threadId
  );

const registryToolNames = (page, threadId) =>
  page.evaluate(async ({ threadId }) => {
    const mod = await import('/task-management/src/components/ai/runtime/conversationRuntimeRegistry.ts');
    const dbMod = await import('/task-management/src/db/index.ts');
    const reg = mod.getInstalledRuntimeRegistry() ?? mod.acquireSharedRegistry(dbMod.db);
    const keys = Object.keys(reg.getSnapshot());
    const key = keys.find((k) => k === 'conversation:' + threadId) ?? keys[0];
    if (!key) return { key: null, phase: null, status: null, names: [], calls: [], results: [], archived: null };
    const signal = reg.getUiSignal(key);
    const events = signal?.toolEvents ?? [];
    // A turn end does not clear the entry; if it was re-keyed, the archived view state still
    // carries the last turn's tool events.
    const view = reg.getViewState(key);
    const events2 = view?.toolEvents ?? [];
    const all = [...events2, ...events].filter((e, i, arr) => arr.findIndex((x) => x.id === e.id) === i);
    return {
      key,
      phase: signal?.phase ?? null,
      status: signal?.status ?? null,
      names: [...new Set(all.map((e) => e.name))],
      calls: all.filter((e) => e.phase === 'call').map((e) => ({ name: e.name, args: e.args })),
      results: all.filter((e) => e.phase === 'result').map((e) => ({ name: e.name, result: e.result })),
      archived: view?.phase ?? null,
    };
  }, { threadId });

const waitAssistantAfter = async (page, threadId, sinceIso, timeoutMs) => {
  const t0 = Date.now();
  for (;;) {
    const rows = await dumpAnswer(page, threadId);
    const fresh = rows.filter((r) => r.createdAt > sinceIso);
    if (fresh.some((r) => r.role === 'assistant' && r.content.trim())) return fresh;
    if (Date.now() - t0 > timeoutMs) return fresh;
    await page.waitForTimeout(5000);
  }
};

const answerPass = (fresh, toolNames, allowedTools, toolResults) => {
  const answers = fresh.filter((r) => r.role === 'assistant');
  const text = answers.map((r) => r.content).join('\n');
  return {
    assistantRows: answers.length,
    answerHasDetail: text.includes(DETAIL),
    toolResultHasDetail: (toolResults ?? []).some((r) => String(r.result ?? '').includes(DETAIL)),
    toolsCalled: toolNames.filter((n) => allowedTools.includes(n)),
    toolPass: toolNames.some((n) => allowedTools.includes(n)),
    answerTail: text.slice(-500),
  };
};

// ---------------------------------------------------------------- drawer shell
async function runDrawer() {
  const { browser, context, page, pageErrors } = await newPage();
  const shell = { threadId: null };
  try {
    await page.goto(BASE, { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    // Seed a global-scope legacy thread so the drawer adopts it on bootstrap.
    await page.evaluate(
      async ({ seed, threadRow }) => {
        await new Promise((resolve, reject) => {
          const open = indexedDB.open('PersonalTaskPlannerDB');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction(['settings', 'chatThreads', 'chatMessages'], 'readwrite');
            const s = tx.objectStore('settings');
            s.put({ key: 'ninerouter_endpoint', value: seed.ENDPOINT });
            s.put({ key: 'ninerouter_api_key', value: seed.TOKEN });
            s.put({ key: 'ninerouter_default_model', value: seed.MODEL });
            tx.objectStore('chatThreads').put(threadRow.thread);
            const msgs = tx.objectStore('chatMessages');
            for (const row of threadRow.rows) msgs.put(row);
            tx.oncomplete = () => resolve(undefined);
            tx.onerror = () => reject(tx.error);
          };
        });
      },
      {
        seed: { ENDPOINT, TOKEN, MODEL },
        threadRow: (() => {
          const id = 'th-p3-drawer';
          const now = Date.now() - 3600_000;
          return { thread: { id, scopeKey: 'global', scopeType: 'global', title: 'P3 Drawer', createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() }, rows: rowsFor(id, now) };
        })(),
      }
    );
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(3000);
    shell.threadId = 'th-p3-drawer';

    await page.keyboard.press('Alt+3');
    const widget = page.getByTestId('ai-chat-widget');
    await widget.waitFor({ state: 'visible', timeout: 20000 });
    const box = page.getByLabel('Nội dung tin nhắn trò chuyện AI').last();
    await box.click();
    await box.fill(QUESTION);
    const since = new Date().toISOString();
    await page.keyboard.press('Meta+Enter');

    const fresh = await waitAssistantAfter(page, shell.threadId, since, 360000);
    const tools = await registryToolNames(page, shell.threadId);
    shell.result = { ...answerPass(fresh, tools.names, DRAWER_TOOLS, tools.results), toolNames: tools.names, toolCalls: tools.calls.slice(0, 8), toolResults: (tools.results ?? []).map((r) => ({ name: r.name, hasDetail: String(r.result ?? '').includes(DETAIL) })), registryKey: tools.key, phase: tools.phase };
    shell.pass = Boolean(pageErrors.length === 0 && shell.result.toolPass && shell.result.answerHasDetail);
    shell.pageErrors = pageErrors;
  } catch (e) {
    shell.error = String(e);
    shell.pass = false;
  } finally {
    await context.close();
    await browser.close();
  }
  out.shells.drawer = shell;
}

// ---------------------------------------------------------------- game shell
async function runGame() {
  const { browser, context, page, pageErrors } = await newPage();
  const TEAM_ID = 'team-p3-game';
  const shell = { teamId: TEAM_ID, threadId: 'th-p3-game' };
  try {
    await page.addInitScript(
      ({ TEAM_ID }) => {
        window.localStorage.setItem('taskmate_workbench_layout_v3', JSON.stringify({
          state: { leftActiveId: 'ai_staff', rightActiveId: null, bottomActiveId: null, openTabs: [{ id: 'ai_office_game', title: 'AI Office 3D', viewType: 'ai_office_game', closable: true, pinned: false }], activeTabId: 'ai_office_game' },
          version: 0,
        }));
      },
      { TEAM_ID }
    );
    await page.goto(BASE, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const now = Date.now() - 3600_000;
    await page.evaluate(
      async ({ seed, thread, rows }) => {
        await new Promise((resolve, reject) => {
          const open = indexedDB.open('PersonalTaskPlannerDB');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const stores = ['settings', 'aiEmployees', 'aiLeads', 'aiTeams', 'aiTeamMembers', 'chatThreads', 'chatMessages'];
            const tx = db.transaction(stores, 'readwrite');
            const iso = new Date().toISOString();
            const s = tx.objectStore('settings');
            s.put({ key: 'ninerouter_endpoint', value: seed.ENDPOINT });
            s.put({ key: 'ninerouter_api_key', value: seed.TOKEN });
            s.put({ key: 'ninerouter_default_model', value: seed.MODEL });
            tx.objectStore('aiEmployees').put({ id: seed.empId, name: 'An', role: 'Chuyên viên đối soát', capability: 'Đối soát đơn hàng', persona: 'Trả lời ngắn.', model: '', createdAt: iso, updatedAt: iso });
            tx.objectStore('aiLeads').put({ id: seed.leadId, name: 'Luka Lead', role: 'Trưởng nhóm', capability: 'Điều phối', persona: '', model: '', createdAt: iso, updatedAt: iso });
            tx.objectStore('aiTeams').put({ id: seed.teamId, name: 'P3 Game Team', leadId: seed.leadId, budgetTokens: 500000, createdAt: iso, updatedAt: iso });
            tx.objectStore('aiTeamMembers').put({ id: 'mem-p3g-lead', teamId: seed.teamId, agentId: seed.leadId, role: 'lead', budgetTokens: 250000, usedTokens: 0 });
            tx.objectStore('aiTeamMembers').put({ id: 'mem-p3g-an', teamId: seed.teamId, agentId: seed.empId, role: 'employee', budgetTokens: 250000, usedTokens: 0 });
            tx.objectStore('chatThreads').put(thread);
            const msgs = tx.objectStore('chatMessages');
            for (const row of rows) msgs.put(row);
            tx.oncomplete = () => resolve(undefined);
            tx.onerror = () => reject(tx.error);
          };
        });
      },
      {
        seed: { ENDPOINT, TOKEN, MODEL, teamId: TEAM_ID, leadId: 'lead-p3-game', empId: 'emp-p3-game-an' },
        thread: { id: shell.threadId, scopeKey: `game:${TEAM_ID}`, scopeType: 'game', entityId: TEAM_ID, title: 'Game P3', createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() },
        rows: rowsFor(shell.threadId, now),
      }
    );
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(4000);

    await page.locator('.ai-office-game__tag').first().click({ force: true, timeout: 30000 }).catch(async () => {
      await page.evaluate(() => document.querySelector('.ai-office-game__tag')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    });
    const modal = page.getByRole('dialog', { name: 'Hội thoại Văn phòng AI' });
    await modal.waitFor({ state: 'visible', timeout: 30000 });
    const box = modal.locator('textarea').first();
    await box.fill(QUESTION);
    const since = new Date().toISOString();
    await modal.getByRole('button', { name: 'Gửi' }).click();

    const fresh = await waitAssistantAfter(page, shell.threadId, since, 360000);
    const tools = await registryToolNames(page, shell.threadId);
    shell.result = { ...answerPass(fresh, tools.names, DRAWER_TOOLS, tools.results), toolNames: tools.names, toolCalls: tools.calls.slice(0, 8), toolResults: (tools.results ?? []).map((r) => ({ name: r.name, hasDetail: String(r.result ?? '').includes(DETAIL) })), registryKey: tools.key, phase: tools.phase };
    shell.pass = Boolean(pageErrors.length === 0 && shell.result.toolPass && shell.result.answerHasDetail);
    shell.pageErrors = pageErrors;
  } catch (e) {
    shell.error = String(e);
    shell.pass = false;
  } finally {
    await context.close();
    await browser.close();
  }
  out.shells.game = shell;
}

// ---------------------------------------------------------------- team shell
async function runTeam() {
  const { browser, context, page, pageErrors } = await newPage();
  const TEAM_ID = 'team-p3-team';
  const shell = { teamId: TEAM_ID, threadId: 'th-p3-team' };
  try {
    await page.addInitScript(
      ({ TEAM_ID }) => {
        window.localStorage.setItem('taskmate_workbench_layout_v3', JSON.stringify({
          state: { leftActiveId: 'ai_staff', rightActiveId: null, bottomActiveId: null, openTabs: [{ id: `team_workspace:${TEAM_ID}`, title: 'P3 Team', viewType: 'team_workspace', closable: true, pinned: false, params: { teamId: TEAM_ID } }], activeTabId: `team_workspace:${TEAM_ID}` },
          version: 0,
        }));
      },
      { TEAM_ID }
    );
    await page.goto(BASE, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const now = Date.now() - 3600_000;
    await page.evaluate(
      async ({ seed, thread, rows }) => {
        await new Promise((resolve, reject) => {
          const open = indexedDB.open('PersonalTaskPlannerDB');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const stores = ['settings', 'aiEmployees', 'aiLeads', 'aiTeams', 'aiTeamMembers', 'chatThreads', 'chatMessages'];
            const tx = db.transaction(stores, 'readwrite');
            const iso = new Date().toISOString();
            const s = tx.objectStore('settings');
            s.put({ key: 'ninerouter_endpoint', value: seed.ENDPOINT });
            s.put({ key: 'ninerouter_api_key', value: seed.TOKEN });
            s.put({ key: 'ninerouter_default_model', value: seed.MODEL });
            tx.objectStore('aiEmployees').put({ id: seed.empId, name: 'An', role: 'Chuyên viên đối soát', capability: 'Đối soát đơn hàng', persona: 'Trả lời ngắn.', model: '', createdAt: iso, updatedAt: iso });
            tx.objectStore('aiLeads').put({ id: seed.leadId, name: 'Luka Lead', role: 'Trưởng nhóm', capability: 'Điều phối', persona: '', model: '', createdAt: iso, updatedAt: iso });
            tx.objectStore('aiTeams').put({ id: seed.teamId, name: 'P3 Team', leadId: seed.leadId, budgetTokens: 500000, createdAt: iso, updatedAt: iso });
            tx.objectStore('aiTeamMembers').put({ id: 'mem-p3t-lead', teamId: seed.teamId, agentId: seed.leadId, role: 'lead', budgetTokens: 250000, usedTokens: 0 });
            tx.objectStore('aiTeamMembers').put({ id: 'mem-p3t-an', teamId: seed.teamId, agentId: seed.empId, role: 'employee', budgetTokens: 250000, usedTokens: 0 });
            tx.objectStore('chatThreads').put(thread);
            const msgs = tx.objectStore('chatMessages');
            for (const row of rows) msgs.put(row);
            tx.oncomplete = () => resolve(undefined);
            tx.onerror = () => reject(tx.error);
          };
        });
      },
      {
        seed: { ENDPOINT, TOKEN, MODEL, teamId: TEAM_ID, leadId: 'lead-p3-team', empId: 'emp-p3-team-an' },
        thread: { id: shell.threadId, scopeKey: `team:${TEAM_ID}`, scopeType: 'team', entityId: TEAM_ID, title: 'P3 Team', createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() },
        rows: rowsFor(shell.threadId, now),
      }
    );
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(4000);

    const view = page.getByTestId('team-workspace-view');
    await view.waitFor({ state: 'visible', timeout: 30000 });
    const box = view.getByLabel('Nội dung tin nhắn trò chuyện AI').first();
    await box.waitFor({ state: 'visible', timeout: 60000 });
    await box.click();
    await box.fill(QUESTION);
    const since = new Date().toISOString();
    await page.keyboard.press('Meta+Enter');

    const fresh = await waitAssistantAfter(page, shell.threadId, since, 420000);
    const steps = await page.evaluate(async ({ TEAM_ID }) => {
      const mod = await import('/task-management/src/services/ai/office/teamRunManager.ts');
      const dbMod = await import('/task-management/src/db/index.ts');
      const run = mod.peekRun(dbMod.db, TEAM_ID);
      if (!run) return { names: [], calls: [], phase: null };
      const st = run.getState();
      const steps = st.agents.flatMap((a) => (a.steps ?? []).map((s) => ({ agentId: a.agentId, label: s.label, toolName: s.toolName, status: s.status })));
      return {
        phase: st.phase,
        names: [...new Set(steps.map((s) => s.toolName).filter(Boolean))],
        calls: steps.filter((s) => s.toolName).slice(0, 12),
      };
    }, { TEAM_ID });
    shell.result = { ...answerPass(fresh, steps.names, TEAM_TOOLS, []), toolNames: steps.names, toolCalls: steps.calls, phase: steps.phase };
    shell.pass = Boolean(pageErrors.length === 0 && shell.result.toolPass && shell.result.answerHasDetail);
    shell.pageErrors = pageErrors;
  } catch (e) {
    shell.error = String(e);
    shell.pass = false;
  } finally {
    await context.close();
    await browser.close();
  }
  out.shells.team = shell;
}

await runDrawer();
await runGame();
await runTeam();
out.pass = Object.values(out.shells).every((s) => s && s.pass === true);
writeFileSync(join(UDIR, 'p3-history-tools.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out, null, 2));
