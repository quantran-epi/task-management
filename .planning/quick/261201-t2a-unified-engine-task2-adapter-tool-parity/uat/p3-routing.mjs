/**
 * Phase 3 U1 — two-way routing with a REAL LLM, asserted on PERSISTED rows (never UI text).
 *
 * Lead is asked to check with employee An. Asserts on IndexedDB:
 *   - teamMessages: lead -> [an]
 *   - teamMessages: an -> [lead]  (chat or report)
 *   - every one of those routing rows has a chatMessages row with the SAME id
 *   - the lead's final answer shares substance with An's answer (token overlap, not prose equality)
 *
 * Run only after the model guard is green:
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
const TEAM_ID = 'team-p3-routing';
const LEAD_ID = 'lead-p3';
const AN_ID = 'emp-p3-an';

const out = { model: MODEL, teamId: TEAM_ID };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 950 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

const dumpTeam = () =>
  page.evaluate(
    ({ TEAM_ID }) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('PersonalTaskPlannerDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['teamMessages', 'chatMessages'], 'readonly');
          const rows = [];
          const chats = [];
          tx.objectStore('teamMessages').openCursor().onsuccess = (e) => {
            const c = e.target.result;
            if (c) { if (c.value.teamId === TEAM_ID) rows.push(c.value); c.continue(); }
          };
          tx.objectStore('chatMessages').openCursor().onsuccess = (e) => {
            const c = e.target.result;
            if (c) { chats.push({ id: c.value.id, threadId: c.value.threadId, content: c.value.content }); c.continue(); }
          };
          tx.oncomplete = () => resolve({ rows: rows.sort((a, b) => a.seq - b.seq), chats });
        };
      }),
    { TEAM_ID }
  );

/**
 * Content words only. The first version counted every token >= 4 chars, so a lead answer that
 * said nothing came back green on `chưa`, `kiểm`, `nhóm`, `liên` — Vietnamese function words plus
 * generic vocabulary the question itself supplies. Same false-green class as the cursor race test
 * recorded in `.workspace/coordinator/backlog.md` (QUY TẮC TEST).
 */
const STOPWORDS = new Set([
  // Vietnamese function / generic words
  'chưa', 'không', 'được', 'người', 'những', 'chúng', 'trong', 'nhiên', 'thống', 'liệu',
  'kiểm', 'nhóm', 'liên', 'trả lời', 'vấn đề', 'hiện', 'dùng', 'làm', 'cũng', 'nhưng',
  'này', 'đều', 'hoặc', 'nếu', 'thì', 'rằng', 'với', 'cho', 'của', 'các', 'một',
  // English scaffolding that tool output carries
  'list', 'items', 'write', 'doc', 'true', 'false', 'null', 'undefined',
]);

const words = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((w) => w.length >= 5 && !STOPWORDS.has(w));

try {
  await page.addInitScript(
    ({ TEAM_ID }) => {
      window.localStorage.setItem(
        'taskmate_workbench_layout_v3',
        JSON.stringify({
          state: {
            leftActiveId: 'ai_staff',
            rightActiveId: null,
            bottomActiveId: null,
            openTabs: [
              { id: `team_workspace:${TEAM_ID}`, title: 'P3 Team', viewType: 'team_workspace', closable: true, pinned: false, params: { teamId: TEAM_ID } },
            ],
            activeTabId: `team_workspace:${TEAM_ID}`,
          },
          version: 0,
        })
      );
    },
    { TEAM_ID }
  );
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1500);

  await page.evaluate(
    async ({ ENDPOINT, TOKEN, MODEL, TEAM_ID, LEAD_ID, AN_ID }) => {
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('PersonalTaskPlannerDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const stores = ['settings', 'aiEmployees', 'aiLeads', 'aiTeams', 'aiTeamMembers', 'chatThreads', 'chatMessages'];
          const tx = db.transaction(stores, 'readwrite');
          const now = new Date().toISOString();
          const s = tx.objectStore('settings');
          s.put({ key: 'ninerouter_endpoint', value: ENDPOINT });
          s.put({ key: 'ninerouter_api_key', value: TOKEN });
          s.put({ key: 'ninerouter_default_model', value: MODEL });
          const emp = tx.objectStore('aiEmployees'); emp.clear();
          emp.put({ id: AN_ID, name: 'An', role: 'Chuyên viên đối soát', capability: 'Kiểm tra và đối soát luồng xử lý đơn hàng', persona: 'Trả lời ngắn gọn, nêu đúng vấn đề.', model: '', createdAt: now, updatedAt: now });
          const lead = tx.objectStore('aiLeads'); lead.clear();
          lead.put({ id: LEAD_ID, name: 'Luka Lead', role: 'Trưởng nhóm', capability: 'Điều phối và tổng hợp', persona: '', model: '', createdAt: now, updatedAt: now });
          tx.objectStore('aiTeams').put({ id: TEAM_ID, name: 'P3 Routing Team', leadId: LEAD_ID, budgetTokens: 500000, createdAt: now, updatedAt: now });
          const members = tx.objectStore('aiTeamMembers');
          members.put({ id: 'mem-p3-lead', teamId: TEAM_ID, agentId: LEAD_ID, role: 'lead', budgetTokens: 250000, usedTokens: 0 });
          members.put({ id: 'mem-p3-an', teamId: TEAM_ID, agentId: AN_ID, role: 'employee', budgetTokens: 250000, usedTokens: 0 });
          tx.objectStore('chatThreads').clear();
          tx.objectStore('chatMessages').clear();
          tx.oncomplete = () => resolve(undefined);
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    { ENDPOINT, TOKEN, MODEL, TEAM_ID, LEAD_ID, AN_ID }
  );

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(3500);

  const view = page.getByTestId('team-workspace-view');
  await view.waitFor({ state: 'visible', timeout: 30000 });
  const box = view.getByLabel('Nội dung tin nhắn trò chuyện AI').first();
  await box.waitFor({ state: 'visible', timeout: 60000 });
  await box.click();
  await box.fill('Hỏi An giúp tôi: luồng đối soát hiện có vấn đề gì? Sau khi An trả lời, hãy báo lại cho tôi.');
  await page.keyboard.press('Meta+Enter');

  // Wait: a lead->an routing row exists, an->lead row exists, and the team is idle again.
  const t0 = Date.now();
  let snapshot = { rows: [], chats: [] };
  for (;;) {
    await page.waitForTimeout(3000);
    snapshot = await dumpTeam();
    const leadToAn = snapshot.rows.some((r) => r.from === LEAD_ID && r.to.includes(AN_ID));
    const anToLead = snapshot.rows.some((r) => r.from === AN_ID && r.to.includes(LEAD_ID));
    const idle = await page.evaluate(async ({ TEAM_ID }) => {
      const mod = await import('/task-management/src/services/ai/office/teamRunManager.ts');
      const dbMod = await import('/task-management/src/db/index.ts');
      const run = mod.peekRun(dbMod.db, TEAM_ID);
      if (!run) return false;
      const st = run.getState();
      const busy = st.agents.some((a) => !['done', 'stopped', 'error'].includes(a.status));
      return !busy && !['running', 'preparing', 'queued'].includes(st.phase);
    }, { TEAM_ID }).catch(() => false);
    if (leadToAn && anToLead && idle && Date.now() - t0 > 8000) break;
    if (Date.now() - t0 > 360000) break;
  }

  const rows = snapshot.rows;
  const chatIds = new Set(snapshot.chats.map((c) => c.id));
  const leadToAnRows = rows.filter((r) => r.from === LEAD_ID && r.to.includes(AN_ID));
  const anToLeadRows = rows.filter((r) => r.from === AN_ID && r.to.includes(LEAD_ID));
  const anReplies = anToLeadRows.filter((r) => ['chat', 'report', 'synthesis'].includes(r.kind));
  const leadAnswers = rows.filter((r) => r.from === LEAD_ID && r.to.includes('user'));
  const finalLead = leadAnswers[leadAnswers.length - 1];

  const anWords = new Set(anReplies.flatMap((r) => words(r.content)));
  const leadWords = new Set(words(finalLead?.content ?? ''));
  const shared = [...anWords].filter((w) => leadWords.has(w));

  out.sentQuestionRows = rows.filter((r) => r.from === 'user').map((r) => r.content).slice(0, 2);
  out.routing = {
    leadToAnRows: leadToAnRows.length,
    leadToAnSample: leadToAnRows.map((r) => ({ id: r.id, kind: r.kind, to: r.to, content: r.content.slice(0, 160) })),
    anToLeadRows: anToLeadRows.length,
    anToLeadSample: anToLeadRows.map((r) => ({ id: r.id, kind: r.kind, to: r.to, content: r.content.slice(0, 160) })),
    leadAnswerRows: leadAnswers.length,
    leadFinal: (finalLead?.content ?? '').slice(0, 400),
  };
  out.chatRowSameId = {
    leadToAnAllPresent: leadToAnRows.every((r) => chatIds.has(r.id)),
    anToLeadAllPresent: anToLeadRows.every((r) => chatIds.has(r.id)),
    leadToAnIds: leadToAnRows.map((r) => r.id),
    anToLeadIds: anToLeadRows.map((r) => r.id),
  };
  // A REAL hand-off: the lead's answer must echo at least one distinctive identifier An produced
  // (a tool name, an id, a code) AND at least 4 content words. Two generic words is not evidence
  // that the answer came from An rather than from the lead's own reasoning.
  const distinctive = shared.filter((w) => /[0-9_]/.test(w) || w.length >= 8);
  out.answerMentionsAnContent = {
    sharedTokens: shared.slice(0, 12),
    sharedCount: shared.length,
    distinctiveTokens: distinctive.slice(0, 8),
    distinctiveCount: distinctive.length,
    pass: distinctive.length >= 1 && shared.length >= 4,
  };
  out.pageErrors = pageErrors;
  out.pass = Boolean(
    pageErrors.length === 0 &&
      leadToAnRows.length > 0 &&
      anToLeadRows.length > 0 &&
      out.chatRowSameId.leadToAnAllPresent &&
      out.chatRowSameId.anToLeadAllPresent &&
      out.answerMentionsAnContent.pass
  );
} catch (e) {
  out.error = String(e);
  out.pass = false;
} finally {
  await context.close();
  await browser.close();
  writeFileSync(join(UDIR, 'p3-routing.json'), `${JSON.stringify(out, null, 2)}\n`);
  console.log(JSON.stringify(out, null, 2));
}
