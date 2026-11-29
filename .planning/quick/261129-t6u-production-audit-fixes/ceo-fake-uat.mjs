/** Local-only CEO→leader UAT. Fake key + fake SSE; no external AI call. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '../../../node_modules/playwright/index.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname);
const KEY = 'local-uat-fake-key';
const APP = 'http://127.0.0.1:5189/task-management/';

const calls = [];
const externalCalls = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (!url.includes('localhost:20128')) {
      if (req.headers().authorization?.startsWith('Bearer ')) externalCalls.push(url);
      return route.continue();
    }
    if (url.includes('/v1/models')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: [{ id: 'local-fake-model' }] }),
      });
    }
    if (!url.includes('/v1/chat/completions')) {
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    }

    const body = JSON.parse(req.postData() || '{}');
    const names = (body.tools ?? []).map((tool) => tool.function?.name).filter(Boolean);
    const messages = body.messages ?? [];
    const lastUser = messages.filter((message) => message.role === 'user').slice(-1)[0];
    const userText = String(lastUser?.content ?? '');
    const toolText = messages
      .filter((message) => message.role === 'tool')
      .map((message) => String(message.content ?? ''))
      .join('\n');
    const isLead = names.includes('delegate_batch') && names.includes('send_message');
    const call = {
      n: calls.length,
      isLead,
      auth: req.headers().authorization ?? '',
      lastUser: userText.slice(-400),
      toolText: toolText.slice(-400),
      toolName: '',
    };
    calls.push(call);

    let delta = { content: 'Đã xử lý local.' };
    let extraChunk;
    if (isLead && userText.toLowerCase().includes('brainstorm')
      && !calls.some((row) => row.toolName === 'delegate_batch')) {
      call.toolName = 'delegate_batch';
      delta = {
        tool_calls: [{ index: 0, id: `call_${call.n}`, type: 'function', function: { name: 'delegate_batch', arguments: '' } }],
      };
      extraChunk = {
        choices: [{ delta: { tool_calls: [{ index: 0, function: {
          arguments: JSON.stringify({ assignments: [{ agentId: 'emp-1', task: 'Brainstorm local: hãy hỏi user nếu cần input.' }] }),
        } }] } }],
      };
    } else if (!isLead && userText.includes('Brainstorm local')
      && !calls.some((row) => row.toolName === 'send_message')) {
      call.toolName = 'send_message';
      delta = {
        tool_calls: [{ index: 0, id: `call_${call.n}`, type: 'function', function: { name: 'send_message', arguments: '' } }],
      };
      extraChunk = {
        choices: [{ delta: { tool_calls: [{ index: 0, function: {
          arguments: JSON.stringify({ to: ['user'], content: 'Cần input để tiếp tục brainstorm.' }),
        } }] } }],
      };
    }
    const first = `data: ${JSON.stringify({ choices: [{ delta, finish_reason: call.toolName ? 'tool_calls' : 'stop' }] })}\n\n`;
    const second = extraChunk ? `data: ${JSON.stringify(extraChunk)}\n\n` : '';
    return route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `${first}${second}data: [DONE]\n\n`,
    });
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(`${APP}?ceo-fake=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((key) => new Promise((resolve, reject) => {
    const open = indexedDB.open('PersonalTaskPlannerDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction([
        'aiEmployees', 'aiLeads', 'aiTeams', 'aiTeamMembers', 'aiTeamBatches', 'aiTeamAssignments', 'settings',
      ], 'readwrite');
      const now = new Date().toISOString();
      for (const store of ['aiEmployees', 'aiLeads', 'aiTeams', 'aiTeamMembers', 'aiTeamBatches', 'aiTeamAssignments']) {
        tx.objectStore(store).clear();
      }
      tx.objectStore('aiEmployees').put({
        id: 'emp-1', name: 'Emp One', role: 'dev', capability: 'code', persona: '',
        model: 'local-fake-model', createdAt: now, updatedAt: now,
      });
      tx.objectStore('aiLeads').put({
        id: 'lead-1', name: 'Lead One', role: 'lead', capability: 'plan', persona: '',
        model: 'local-fake-model', createdAt: now, updatedAt: now,
      });
      tx.objectStore('aiTeams').put({
        id: 'team-a', name: 'Team A', leadId: 'lead-1', budgetTokens: 100000,
        autoSplitEnabled: false, autoApproveMutations: false, concurrencyLimit: 2,
        createdAt: now, updatedAt: now,
      });
      tx.objectStore('aiTeamMembers').put({
        id: 'member-1', teamId: 'team-a', agentId: 'emp-1', role: 'member',
        budgetTokens: 10000, usedTokens: 0, createdAt: now, updatedAt: now,
      });
      tx.objectStore('aiTeamBatches').put({
        id: 'batch-1', teamId: 'team-a', threadId: 'thread-1', batchIndex: 2,
        userRequest: 'UAT seed', leadId: 'lead-1',
        planSnapshot: { original: [{ agentId: 'emp-1', agentName: 'Emp One', task: 'NeedInput task' }] },
        planDecision: 'approved', startedAt: now, abortedBy: 'none',
      });
      tx.objectStore('aiTeamAssignments').put({
        id: 'assign-1', batchId: 'batch-1', agentId: 'emp-1', agentName: 'Emp One',
        model: 'local-fake-model', task: 'NeedInput task', runStatus: 'needs-input',
        stopReason: 'none', attemptNo: 1, incomplete: true, queuedAt: now,
        startedAt: now, needInputMessageId: 'msg-needinput-uat',
      });
      tx.objectStore('settings').put({ key: 'ninerouter_api_key', value: key });
      tx.objectStore('settings').put({ key: 'ninerouter_endpoint', value: 'http://localhost:20128' });
      tx.objectStore('settings').put({ key: 'ninerouter_default_model', value: 'local-fake-model' });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  }), KEY);
  await page.evaluate(() => localStorage.setItem('taskmate_workbench_layout_v3', JSON.stringify({
    state: {
      leftActiveId: 'ai_staff',
      openTabs: [{ id: 'ai_office_game', title: 'AI Office 3D', viewType: 'ai_office_game', closable: true, pinned: false }],
      activeTabId: 'ai_office_game',
    },
    version: 0,
  })));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.ai-office-game__camera', { timeout: 20000 });

  // Prime the app's module-level key cache with the same call the Settings card uses.
  await page.evaluate(async (key) => {
    const mod = await import('/task-management/src/services/ai/nineRouterTokenService.ts');
    await mod.setNineRouterApiKey(key);
    await mod.setNineRouterConfig({ endpoint: 'http://localhost:20128', defaultModel: 'local-fake-model' });
  }, KEY);

  // NeedInput → real mention to the asking agent + replyToId correlation.
  const tray = page.locator('.ai-office-game__needinput');
  await tray.locator('input').first().fill('Đây là phản hồi UAT.');
  await tray.getByRole('button', { name: 'Phản hồi' }).click();
  await page.waitForTimeout(1500);
  const needInputReply = await page.evaluate(() => ({
    status: document.querySelector('.ai-office-game__status')?.textContent?.trim() ?? '',
    toasts: [...document.querySelectorAll('.ai-office-game__toast')].map((node) => node.textContent?.trim()),
    tray: document.querySelector('.ai-office-game__needinput')?.textContent?.trim() ?? '',
  }));

  // CEO → leader brainstorm → pendingPlan card → approval → dispatch → NeedInput to user.
  await page.getByRole('button', { name: 'Mở lệnh CEO' }).click();
  await page.getByRole('button', { name: /Brainstorm/ }).click();
  const planCard = page.locator('[aria-label="Duyệt kế hoạch phân việc"]');
  await planCard.waitFor({ timeout: 10000 });
  const planCardText = (await planCard.textContent())?.trim() ?? '';
  await planCard.getByRole('button', { name: 'Chấp thuận kế hoạch' }).click();
  await page.waitForTimeout(10000);
  const final = await page.evaluate(() => ({
    status: document.querySelector('.ai-office-game__status')?.textContent?.trim() ?? '',
    rail: document.querySelector('.ai-office-game__leader-rail')?.textContent?.trim()?.slice(0, 900) ?? '',
    needinput: document.querySelector('.ai-office-game__needinput')?.textContent?.trim() ?? '',
    errors: [],
  }));
  const screenshot = path.join(OUT, 'ceo-fake-1280.png');
  await page.screenshot({ path: screenshot });

  const evidence = {
    mode: 'fake-model-local-only',
    keyLabel: KEY,
    endpoint: 'http://localhost:20128',
    endpointIntercepted: true,
    externalCalls,
    assertions: {
      needInputMention: calls[0]?.lastUser.includes('@[Emp One](agent:emp-1)') ?? false,
      needInputReplyCorrelated: needInputReply.status.includes('replyToId msg-needinput-uat'),
      needInputTrayCleared: needInputReply.tray === '',
      brainstormReachedLeader: calls.some((call) => call.isLead && call.lastUser.toLowerCase().includes('brainstorm')),
      planCardShown: planCardText.includes('Brainstorm local'),
      planApproved: final.rail.includes('Kế hoạch 1: đã duyệt'),
      delegated: calls.some((call) => call.toolText.includes('"status":"dispatched"')
        || call.toolText.includes('"dispatched":')),
      employeeAskedUser: calls.some((call) => !call.isLead && call.lastUser.includes('Brainstorm local')
        && call.toolName === 'send_message'),
      fakeKeyOnly: calls.every((call) => call.auth === `Bearer ${KEY}`),
      noExternalCalls: externalCalls.length === 0,
      noPageErrors: errors.length === 0,
    },
    calls: calls.map((call) => ({ ...call, auth: call.auth === `Bearer ${KEY}` ? 'Bearer local-uat-fake-key' : call.auth })),
    needInputReply,
    planCardText,
    final,
    errors,
    screenshot,
  };
  fs.writeFileSync(path.join(OUT, 'ceo-fake-evidence.json'), JSON.stringify(evidence, null, 2));
  for (const [name, ok] of Object.entries(evidence.assertions)) assert.ok(ok, `assertion failed: ${name}`);
  console.log(JSON.stringify(evidence.assertions, null, 2));
  await ctx.close();
} finally {
  await browser.close();
}
