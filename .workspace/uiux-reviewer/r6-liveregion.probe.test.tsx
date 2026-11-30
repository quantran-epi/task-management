/**
 * Round 6 probe — is the live region visually inert?
 * Copy into a throwaway export of the commit under review:
 *   cp .workspace/uiux-reviewer/r6-liveregion.probe.test.tsx /tmp/q5y-r6-src/tests/ai/
 *   cd /tmp/q5y-r6-src && R6_OUT=/tmp/r6.json npx vitest run tests/ai/r6-liveregion.probe.test.tsx
 * Renders each turn state, dumps the live region's computed style and its inline style string.
 */
import { describe, it, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import fs from 'node:fs';
import { AiChatWidget, type AiChatWidgetProps } from '../../src/components/ai/AiChatWidget';

const OUT = process.env.R6_OUT || '/tmp/r6.json';
const collected: unknown[] = [];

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

const approval = { toolName: 'update_task', summary: 'Đổi trạng thái task sang Done' };

const STATES: Array<[string, Partial<AiChatWidgetProps>]> = [
  ['stream', { turn: { status: 'streaming', streamingText: 'x', streamingStatusLabel: 'Đang trả lời…', pendingApproval: null } }],
  ['stream+queue', { turn: { status: 'streaming', streamingText: 'x', streamingStatusLabel: 'Đang trả lời…', pendingApproval: null, queuedCount: 3 } }],
  ['approval+queue', { turn: { status: 'awaiting-approval', streamingText: '', streamingStatusLabel: null, pendingApproval: approval, queuedCount: 3 } }],
  ['idle', {}],
];

describe('r6 live region visibility', () => {
  afterEach(() => {
    cleanup();
    fs.writeFileSync(OUT, JSON.stringify(collected, null, 2));
  });

  for (const [label, props] of STATES) {
    it(label, () => {
      render(<AiChatWidget {...base} {...props} />);
      const live = document.querySelector('[data-testid="ai-turn-status-live"]');
      const statuses = [...document.querySelectorAll('[role="status"]')].map((el) => ({
        testid: el.getAttribute('data-testid'),
        live: el.getAttribute('aria-live'),
        text: (el.textContent ?? '').trim().slice(0, 70),
      }));
      const alerts = [...document.querySelectorAll('[role="alert"]')].map((el) => el.getAttribute('data-testid'));
      if (!live) {
        collected.push({ label, livePresent: false, statuses, alerts });
        return;
      }
      const cs = getComputedStyle(live);
      const inline = live.getAttribute('style') ?? '';
      collected.push({
        label,
        livePresent: true,
        inlineStyle: inline,
        computed: {
          position: cs.position,
          width: cs.width,
          height: cs.height,
          clip: cs.clip,
          clipPath: cs.clipPath,
          overflow: cs.overflow,
          margin: cs.margin,
          padding: cs.padding,
          borderWidth: cs.borderWidth,
          whiteSpace: cs.whiteSpace,
          display: cs.display,
          visibility: cs.visibility,
          opacity: cs.opacity,
        },
        // Browsers serialize `width: 1` as `1px` and `clip: rect(0,0,0,0)` as `rect(0px, ...)`.
        hasSrOnlyInInlineStyle: (() => {
          const norm = inline.replace(/px/g, '').replace(/\s+/g, '');
          return (
            /position:absolute/.test(norm) &&
            /width:1/.test(norm) &&
            /height:1/.test(norm) &&
            /overflow:hidden/.test(norm) &&
            /clip:rect\(0,0,0,0\)/.test(norm) &&
            /margin:-1/.test(norm) &&
            /white-space:nowrap/.test(norm)
          );
        })(),
        role: live.getAttribute('role'),
        ariaLive: live.getAttribute('aria-live'),
        text: (live.textContent ?? '').trim().slice(0, 90),
        statuses,
        alerts,
      });
    });
  }
});
