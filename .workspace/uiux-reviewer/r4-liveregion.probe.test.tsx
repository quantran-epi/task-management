/**
 * Round 4 probe — live-region census + `+N` tag accessibility.
 * NOT a project test: copy into a throwaway export of the commit under review, e.g.
 *   cp .workspace/uiux-reviewer/r4-liveregion.probe.test.tsx /tmp/q5y-r4-src/tests/ai/
 *   cd /tmp/q5y-r4-src && npx vitest run tests/ai/r4-liveregion.probe.test.tsx
 * Prints one JSON line per state; asserts nothing (review reads the numbers).
 */
import { describe, it, afterEach } from 'vitest';
import fs from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { AiChatWidget, type AiChatWidgetProps } from '../../src/components/ai/AiChatWidget';

const OUT = process.env.R4_LIVE_OUT || '/tmp/r4-live-regions.json';
const collected: unknown[] = [];
function record(row: unknown) {
  collected.push(row);
}
const toolbox = {
  selectedModel: 'model-x',
  availableModels: ['model-x'],
  onModelChange: () => {},
  mcpEnabled: false,
  onToggleMcpEnabled: () => {},
};

const base: AiChatWidgetProps = {
  scope: { kind: 'chat', threadId: 'thread-1', scopeKey: 'global', label: 'General Chat: Global' },
  messages: [],
  turn: { status: 'idle', streamingText: '', streamingStatusLabel: null, pendingApproval: null },
  onSubmit: () => {},
  onStop: () => {},
  onResolveApproval: () => {},
  onRetry: () => {},
  error: null,
  toolbox,
  quickPrompts: [],
  onClearThread: () => {},
  emptyState: { heading: 'h', body: 'b' },
  draft: '',
  onDraftChange: () => {},
};

const approval = {
  toolName: 'update_task',
  summary: 'Đổi trạng thái task sang Done',
};

function census(label: string, props: Partial<AiChatWidgetProps>) {
  render(<AiChatWidget {...base} {...props} />);
  const all = [...document.querySelectorAll('[role="status"],[role="alert"],[role="log"]')];
  const rows = all.map((el) => ({
    role: el.getAttribute('role'),
    live: el.getAttribute('aria-live'),
    testid: el.getAttribute('data-testid'),
    text: (el.textContent ?? '').trim().slice(0, 70),
  }));
  const politeStatus = rows.filter((r) => r.role === 'status');
  record({
    label,
    statusTagCount: politeStatus.length,
    statusTags: politeStatus.map((r) => r.testid ?? r.text),
    alertCount: rows.filter((r) => r.role === 'alert').length,
    regions: rows,
  });
  cleanup();
}

describe('r4 live region census', () => {
  afterEach(() => {
    cleanup();
    fs.writeFileSync(OUT, JSON.stringify(collected, null, 2));
  });

  it('idle', () => census('idle', {}));

  it('stream', () =>
    census('stream', {
      turn: {
        status: 'streaming',
        streamingText: 'x',
        streamingStatusLabel: 'Đang trả lời…',
        pendingApproval: null,
      },
    }));

  it('stream+queue', () =>
    census('stream+queue', {
      turn: {
        status: 'streaming',
        streamingText: 'x',
        streamingStatusLabel: 'Đang trả lời…',
        pendingApproval: null,
        queuedCount: 3,
      },
    }));

  it('approval+queue', () =>
    census('approval+queue', {
      turn: {
        status: 'awaiting-approval',
        streamingText: '',
        streamingStatusLabel: null,
        pendingApproval: approval,
        queuedCount: 3,
      },
    }));

  it('approval only', () =>
    census('approval', {
      turn: {
        status: 'awaiting-approval',
        streamingText: '',
        streamingStatusLabel: null,
        pendingApproval: approval,
      },
    }));

  it('+N tag aria', () => {
    render(
      <AiChatWidget
        {...base}
        turn={{
          status: 'awaiting-approval',
          streamingText: '',
          streamingStatusLabel: null,
          pendingApproval: approval,
          queuedCount: 3,
        }}
      />
    );
    const tag = screen.getByText('+3').closest('.ant-tag');
    record({
      tag: {
        text: tag?.textContent,
        title: tag?.getAttribute('title') ?? null,
        ariaLabel: tag?.getAttribute('aria-label') ?? null,
        accessibleName: tag?.getAttribute('aria-label') ?? tag?.textContent,
      },
    });
    cleanup();
  });
});
