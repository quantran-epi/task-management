import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AIChatDrawer } from '../../src/components/ai/AIChatDrawer';
import { TaskPlannerDatabase } from '../../src/db';
import { getOrCreateActiveChatTab } from '../../src/db/repositories/chatTabRepo';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as mcpClient from '../../src/services/ai/mcpClient';
import * as graphitiMcpClient from '../../src/services/ai/graphitiMcpClient';
import {
  resetSharedRegistry,
  awaitRetiredRegistries,
} from '../../src/components/ai/runtime/conversationRuntimeRegistry';

/**
 * A refused send keeps the user's text. The refusal used to live only inside the preparer,
 * which ran AFTER the composer had already cleared — so the toast said "no API key" and the
 * message was gone with it. It is now a send-path refusal: `handleSendTurn` returns `false`
 * and `ChatInputBar` never clears.
 *
 * No API key is the cleanest refusal to drive: deterministic, and it needs no network.
 */

/** The refusal renders in the transcript's error card (`Chi tiết lỗi: …`), as it always has. */
const REFUSAL = /Chưa cấu hình API Key 9router/;

/** Scope the drawer opens on; the tab is created up-front so the send path has a thread. */
const SCOPE_KEY = 'global';

describe('send refusal keeps the composer draft', () => {
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('network disabled in refusal tests');
    }));
    vi.spyOn(graphitiMcpClient, 'getGraphitiMcpToolDefinitions').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverAllMcpTools').mockResolvedValue([]);
    vi.spyOn(mcpClient, 'discoverGatedMcpTools').mockResolvedValue([]);
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'https://example.invalid',
      defaultModel: 'model-x',
      charLimit: 12000,
    });
    db = new TaskPlannerDatabase('test-send-refusal-' + Math.random().toString(36).slice(2));
    await db.open();
  });

  afterEach(async () => {
    cleanup();
    resetSharedRegistry('app-exit');
    await awaitRetiredRegistries();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const composer = () =>
    screen.getByLabelText('Nội dung tin nhắn trò chuyện AI') as HTMLTextAreaElement;

  const openDrawer = async () => {
    await getOrCreateActiveChatTab({ scopeKey: SCOPE_KEY, scopeType: 'global' }, db);
    render(<AIChatDrawer open onClose={vi.fn()} db={db} activeScope={{ type: 'global' }} />);
    await screen.findByTestId('ai-chat-widget');
  };

  it('the refused text is back in the composer when the refusal settles', async () => {
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('');
    await openDrawer();

    fireEvent.change(composer(), { target: { value: 'Câu hỏi bị từ chối' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));

    // Wait for the refusal itself before reading the draft: asserting first would race the
    // catch and pass on the mutation whenever the test happened to teardown first.
    await screen.findByText(REFUSAL);
    await waitFor(() => expect(composer().value).toBe('Câu hỏi bị từ chối'));
    // Refused means no turn: no assistant row, and no fabricated completion.
    const rows = await db.chatMessages.toArray();
    expect(rows.filter((row) => row.role === 'assistant')).toHaveLength(0);
  });

});
