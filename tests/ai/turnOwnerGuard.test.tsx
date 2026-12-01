import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../src/db';
import { acquireSharedRegistry } from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import { conversationKeyForTab } from '../../src/components/ai/runtime/tabRuntimes';
import { buildScopeKey } from '../../src/db/repositories/chatRepo';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';

/**
 * The behavioural half of the turn-owner guard. The design's §5.1/§5.2 cases pin the owner map
 * and the file structure; neither can tell a working guard from a deleted one, so this suite
 * drives a real send.
 *
 * A `team` scope is owned by `teamRunCoordinator`; the drawer must refuse before
 * `registry.submit`, so no turn is ever queued. The scope reaches the drawer unvalidated from the
 * popout hash and from persisted localStorage — that is why the refusal lives at the send path.
 */

const messages = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('../../src/components/ui/message', () => ({ useMessage: () => messages }));

const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const REFUSAL = 'Phạm vi này do team coordinator sở hữu, không gửi từ khung chat được.';

describe('AIChatDrawer refuses a coordinator-owned scope', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    vi.clearAllMocks();
    db = new TaskPlannerDatabase('test-turn-owner-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    await db.delete();
  });

  /**
   * Any runtime the registry holds for a conversation the drawer could have used. The registry
   * exposes no key listing, so this asks about every persisted chat tab plus the scope key.
   * A queued send and a running send both materialise as a runtime, so zero means nothing was
   * created at all.
   */
  const liveTurns = async (registry: ReturnType<typeof acquireSharedRegistry>): Promise<number> => {
    const tabs = await db.chatTabs.toArray();
    const keys = new Set(tabs.map((tab) => conversationKeyForTab(tab.id)));
    keys.add(conversationKeyForTab(buildScopeKey('team', TEAM_ID)));
    return [...keys].filter((key) => registry.peek(key) !== undefined).length;
  };

  it('shows the toast, submits nothing, and queues nothing for a team scope', async () => {
    const registry = acquireSharedRegistry(db);
    const submitSpy = vi.spyOn(registry, 'submit');

    render(
      <AIChatDrawer
        open={true}
        onClose={vi.fn()}
        activeScope={{ type: 'team', id: TEAM_ID }}
        db={db}
      />
    );

    const composer = (await screen.findByLabelText(
      'Nội dung tin nhắn trò chuyện AI'
    )) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: 'gửi vào phạm vi team' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(REFUSAL));

    // 1. No turn was submitted (§: the guard sits before `registry.submit`).
    expect(submitSpy).toHaveBeenCalledTimes(0);
    // 2. Nothing queued: the registry holds no runtime for any conversation.
    expect(await liveTurns(registry)).toBe(0);
    // 3. No turn rows were written — neither the chat transcript nor the routing log.
    expect(await db.chatMessages.count()).toBe(0);
    expect(await db.teamMessages.count()).toBe(0);
    // 4. The refused text is still in the composer: `handleSendTurn` returns `false`, and
    //    `ChatInputBar` only clears once a submit is admitted.
    await waitFor(() => expect(composer.value).toBe('gửi vào phạm vi team'));

    submitSpy.mockRestore();
  });

  it('still submits on an ordinary scope, so the guard is not a blanket refusal', async () => {
    // A key must exist here: the send path refuses (and keeps the draft) BEFORE `submit` when
    // none is stored, which would make this case pass without ever exercising the owner guard.
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('test-key');
    const registry = acquireSharedRegistry(db);
    const submitSpy = vi.spyOn(registry, 'submit');

    render(<AIChatDrawer open={true} onClose={vi.fn()} activeScope={{ type: 'global' }} db={db} />);

    const composer = (await screen.findByLabelText(
      'Nội dung tin nhắn trò chuyện AI'
    )) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: 'xin chào' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));

    // The turn gets past the guard and reaches the registry. Whether it completes is not this
    // case's business (there is no API key in the fixture).
    await waitFor(() => expect(submitSpy).toHaveBeenCalled());
    expect(messages.error).not.toHaveBeenCalledWith(REFUSAL);
    // An admitted submit still clears the composer — the refusal fix must not regress this.
    await waitFor(() => expect(composer.value).toBe(''));

    submitSpy.mockRestore();
  });
});
