/**
 * Integration pin for scope admission (FINDING-1, vòng 2).
 *
 * Every case here fails when the matching guard in `AIChatDrawer` is removed; the unit tests in
 * `tests/ai/turnOwner.test.ts` cannot see any of them because they never go through the drawer.
 * Measured mutations:
 *  - bootstrap guard  ⇒ "creates no tab" + "no tab strip" red
 *  - `/clear` guard   ⇒ "/clear leaves the team thread untouched" red
 *  - close-tab guard  ⇒ "closing a leftover team tab keeps its messages" red
 *
 * The global case is the control: without it, "team transcript untouched" also passes when
 * `/clear` or the close button is dead for everyone.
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

  it('closing a leftover team tab keeps the team messages (close-tab guard)', async () => {
    // A tab in a coordinator-owned scope can only be a leftover from before admission existed.
    // The tab DOES render (measured), so the close button is reachable — reachable is not the
    // same as harmless: `deleteChatTab` drops the messages too. `tabs` ends at 1 either way
    // because the delete recreates an empty tab, so the messages are the thing to assert.
    const db = new TaskPlannerDatabase('probe-team-close');
    await seedTeamThread(db);
    const now = new Date().toISOString();
    await db.chatTabs.add({
      id: 'leftover-tab',
      scopeType: 'team',
      scopeKey: 'team:t1',
      entityId: 't1',
      threadId: 'team-thread',
      title: 'Team leftover',
      type: 'chat',
      active: true,
      createdAt: now,
      updatedAt: now,
    } as never);

    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'team', id: 't1', title: 'Team' }} />);
    const closeButton = await screen.findByLabelText('Đóng Team leftover', undefined, { timeout: 8000 });
    fireEvent.click(closeButton);
    await settle(1500);

    expect(await db.chatMessages.where('threadId').equals('team-thread').count(), 'transcript team không được bị đóng tab xoá').toBe(1);
  }, 40000);
});
