/**
 * Integration pin for scope admission (FINDING-1, vòng 2).
 *
 * The ONLY test that fails when the `currentScope` guard in `AIChatDrawer` is removed: the unit
 * tests in `tests/ai/turnOwner.test.ts` never go through `currentScope`, so a source-level pin
 * there cannot see it. Measured: removing `|| !isConversationScopeType(internalScope.type)`
 * turns the first two cases red and leaves `turnOwner.test.ts` green.
 *
 * The third case is the control: without it, "team transcript untouched" also passes when
 * `/clear` is broken for everyone.
 *
 * `tests/setup.ts` already installs the IndexedDB shim — never re-import it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TaskPlannerDatabase } from '../../src/db';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';

vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('k');
vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
  endpoint: 'https://example.invalid',
  model: 'm',
} as never);

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Seed a real team transcript: the drawer must never adopt it. */
async function seedTeamThread(db: TaskPlannerDatabase) {
  const now = new Date().toISOString();
  await db.chatThreads.add({
    id: 'team-thread',
    scopeKey: 'team:t1',
    scopeType: 'team',
    entityId: 't1',
    title: 'Team',
    createdAt: now,
    updatedAt: now,
  } as never);
  await db.chatMessages.add({
    id: 'm1',
    threadId: 'team-thread',
    role: 'user',
    content: 'team visible row',
    createdAt: now,
    updatedAt: now,
  } as never);
}

async function confirmClearModal() {
  const send = document.querySelector('button[aria-label="Gửi tin nhắn"]') as HTMLButtonElement | null;
  send?.click();
  await settle(1200);
  const ok = [...document.querySelectorAll('.ant-modal button, [role="dialog"] button')].find((b) =>
    /Xóa tin nhắn/.test(b.textContent || '')
  ) as HTMLButtonElement | undefined;
  ok?.click();
  await settle(2500);
}

describe('team scope is not admitted by the drawer (FINDING-1)', () => {
  it('creates no tab for team:t1', async () => {
    const db = new TaskPlannerDatabase('probe-team-admit');
    await seedTeamThread(db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'team', id: 't1', title: 'Team' }} />);
    await settle(2500);
    const tabs = await db.chatTabs.toArray();
    expect(tabs.some((t) => t.scopeKey === 'team:t1'), 'không được tạo tab cho team').toBe(false);
  }, 30000);

  it('/clear on a team scope leaves the team thread untouched', async () => {
    const db = new TaskPlannerDatabase('probe-team-clear');
    await seedTeamThread(db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'team', id: 't1', title: 'Team' }} />);
    const composer = await screen.findByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(composer, { target: { value: '/clear' } });
    await confirmClearModal();
    expect(await db.chatMessages.where('threadId').equals('team-thread').count(), 'team transcript không được bị /clear xoá').toBe(1);
    expect((await db.chatTabs.toArray()).some((t) => t.scopeKey === 'team:t1')).toBe(false);
  }, 40000);

  it('control: a real global scope still clears its own thread (guard did not disable /clear)', async () => {
    // Without this, "team untouched" also passes when /clear is dead for everyone.
    const db = new TaskPlannerDatabase('probe-global-clear');
    const now = new Date().toISOString();
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
    const composer = await screen.findByLabelText('Nội dung tin nhắn trò chuyện AI');
    await settle(1500);
    const tab = (await db.chatTabs.toArray())[0];
    expect(tab, 'global scope phải có tab').toBeTruthy();
    await db.chatMessages.add({ id: 'g1', threadId: tab!.threadId, role: 'user', content: 'mine', createdAt: now, updatedAt: now } as never);
    fireEvent.change(composer, { target: { value: '/clear' } });
    await confirmClearModal();
    expect(await db.chatMessages.where('threadId').equals(tab!.threadId).count()).toBe(0);
  }, 40000);
});
