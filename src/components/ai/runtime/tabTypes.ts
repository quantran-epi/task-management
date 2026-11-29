import type { ChatGeneratedFile, ChatTokenUsage } from '../../../types/models';
import type { ChatTurnStatus, ChatTurnToolEvent } from './chatTurnRuntime';
import { ACTIVE_AI_STATUSES } from '../../../services/ai/aiTurnManager';

/**
 * Status the chat widget paints. The send prelude must show 'preparing' even when the
 * previous turn left the runtime in a terminal status ('complete'/'error'/'aborted'),
 * not only 'idle' — otherwise turn 2+ has no indicator until runtime.start() publishes.
 */
export function turnStatusForPaint(
  runtimeStatus: ChatTurnStatus | undefined,
  runtimeRunning: boolean,
  preludeActive: boolean
): ChatTurnStatus {
  const status = runtimeStatus ?? 'idle';
  if (preludeActive && !runtimeRunning && !ACTIVE_AI_STATUSES.includes(status)) {
    return 'preparing';
  }
  return status;
}

export type TabRuntimeStatus =
  | 'idle'
  | 'processing'
  | 'interrupted'
  | 'error'
  | 'stale'
  | 'complete';

export type TabRuntimeErrorCode =
  | 'aborted'
  | 'timeout'
  | 'invalid_response'
  | 'tool_schema'
  | 'request_failed'
  | 'provider_unreachable'
  | 'provider_rejected'
  | 'truncated';

export interface TabRuntimeError {
  code: TabRuntimeErrorCode;
  message: string;
  requestId: string;
}

export interface TabRuntime {
  tabId: string;
  threadId: string;
  status: TabRuntimeStatus;
  draft: string;
  attachments: File[];
  references: string[];
  streamingText: string;
  streamingStatus: string | null;
  groundedLoadingStatus: string | null;
  toolProgress: string | null;
  /** Tool badges for this tab's turn; details stay collapsed in the widget (D-04). */
  toolEvents: ChatTurnToolEvent[];
  partialBuffer: string;
  generatedFiles: ChatGeneratedFile[];
  error: TabRuntimeError | null;
  lastSubmittedText: string;
  retryUserMessageId: string | null;
  wizardState: unknown;
  exportState: unknown;
  model: string;
  mcpEnabled: boolean;
  knowledgeEnabled: boolean;
  promptOptions: Record<string, unknown>;
  tokenUsage: ChatTokenUsage | undefined;
  requestController?: AbortController | undefined;
  confirmationResolver?: ((confirmed: boolean) => void) | undefined;
  pendingConfirmation: {
    toolName: string;
    summary: string;
    args?: Record<string, unknown>;
  } | null;
}

export type TabRuntimePatch = Partial<Omit<TabRuntime, 'tabId' | 'threadId'>>;

export function createTabRuntime(
  tabId: string,
  threadId: string,
  overrides: Partial<TabRuntime> = {}
): TabRuntime {
  return {
    tabId,
    threadId,
    status: 'idle',
    draft: '',
    attachments: [],
    references: [],
    streamingText: '',
    streamingStatus: null,
    groundedLoadingStatus: null,
    toolProgress: null,
    toolEvents: [],
    partialBuffer: '',
    generatedFiles: [],
    error: null,
    lastSubmittedText: '',
    retryUserMessageId: null,
    wizardState: null,
    exportState: null,
    model: '',
    mcpEnabled: true,
    knowledgeEnabled: false,
    promptOptions: {},
    tokenUsage: undefined,
    pendingConfirmation: null,
    ...overrides,
  };
}
