import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Tag, Typography, useAntdToken } from '../ui';
import { SyncOutlined, CheckCircleOutlined, StopOutlined } from '../ui/icon';
import type { ChatMessage } from '../../types/models';
import type { AgentRunStatus } from '../../types/aiOffice';
import { formatToolLimitMessage, TOOL_LIMIT_UNCAPPED_MESSAGE, type ChatTurnStatus, type ChatTurnToolEvent } from './runtime/chatTurnRuntime';
import type { McpServerConfig } from '../../services/ai/mcpClient';
import { renderSafeMarkdown } from '../../utils/markdown';
import { ChatTabToolbox } from './ChatTabToolbox';
import { ChatMessageList } from './ChatMessageList';
import { TranscriptSearchBar } from './TranscriptSearchBar';
import { ChatInputBar } from './ChatInputBar';
import { StagedLoadingIndicator, type StagedLoadingStage } from './widget/StagedLoadingIndicator';
import { MutationApprovalCard } from './widget/MutationApprovalCard';
import { PatchDiffApprovalCard } from './widget/PatchDiffApprovalCard';
import type { TaskPlannerDatabase } from '../../db';
import type { ChatTurnApprovalInfo } from './runtime/chatTurnRuntime';

export type AiChatScopeKind = 'chat';

export interface AiChatScope {
  kind: AiChatScopeKind;
  threadId: string;
  scopeKey: string;
  label: string;
}

export interface AiChatQuickPrompt {
  id: string;
  label: string;
  prompt: string;
}

/**
 * Mirrors `ChatTabToolboxProps` minus `compact` (the widget sets that) and minus
 * `onClearContext` (the widget forwards its single `onClearThread` instead, so a
 * host can never hand the widget two different clear behaviours).
 */
export interface AiChatToolboxProps {
  /** Omitted by hosts whose model is not chat-scoped (the team orchestrator picks per agent). */
  selectedModel?: string | undefined;
  availableModels?: string[] | undefined;
  onModelChange?: ((model: string) => void) | undefined;
  onRefreshModels?: (() => Promise<void> | void) | undefined;
  isRefreshingModels?: boolean | undefined;
  mcpEnabled: boolean;
  onToggleMcpEnabled: (tabId: string) => void;
  mcpServers?: McpServerConfig[] | undefined;
  onToggleMcpServer?: ((id: string, enabled: boolean) => void) | undefined;
  onToggleAllMcpServers?: ((enabled: boolean) => void) | undefined;
  onOpenMcpSettings?: (() => void) | undefined;
  onOpenOracleSettings?: (() => void) | undefined;
  oracleToolEnabled?: boolean | undefined;
  onOpenSshFsSettings?: (() => void) | undefined;
  sshFsToolEnabled?: boolean | undefined;
}

export interface AiChatTurnSnapshot {
  status: ChatTurnStatus;
  streamingText: string;
  streamingStatusLabel: string | null;
  pendingApproval: ChatTurnApprovalInfo | null;
  /** Optional host-owned routing key for team coordinator approvals. */
  approvalAgentId?: string | undefined;
  toolLimitRounds?: number | null;
  /** Turns waiting behind the active one on this conversation. Display only. */
  queuedCount?: number | undefined;
}

export interface AiChatWidgetProps {
  scope: AiChatScope;
  messages: ChatMessage[];
  /** Snapshot computed by the host's turn runtime. The widget never owns one. */
  turn: AiChatTurnSnapshot;
  /**
   * Hand the text to the host. Return `false` (sync or as a promise) to refuse — the composer
   * then keeps the draft instead of wiping a message the host never accepted.
   * Fire-and-forget: the host owns the turn hook and the composed messages.
   */
  onSubmit: (text: string) => boolean | Promise<boolean> | void;
  onStop: () => void;
  onResolveApproval: (approved: boolean, agentId?: string) => void;
  artifactApprovalState?: { stale?: boolean; applying?: boolean; error?: string } | undefined;
  artifactDecision?: 'approved' | 'rejected' | undefined;
  toolEventExtensions?: Record<string, React.ReactNode> | undefined;
  onRetry: () => void;
  error: { code: string; message: string } | null;
  toolbox: AiChatToolboxProps;
  quickPrompts: AiChatQuickPrompt[];
  /** Thread-scoped clear only: never workflow state, drafts or other threads. */
  onClearThread: () => void;
  /** Optional "clear everything" affordance; hosts that own global history pass it. */
  onClearAllHistory?: (() => void) | undefined;
  onOpenSettings?: (() => void) | undefined;
  /** Host-business render slots. The widget never knows what they mean (D-25). */
  messageListExtensions?: Record<string, unknown> | undefined;
  transcriptExtensions?: React.ReactNode;
  statusExtensions?: React.ReactNode;
  headerSlot?: React.ReactNode;
  attachedFiles?: string[] | undefined;
  onAttachFile?: ((filePath: string) => void) | undefined;
  onAttachFiles?: ((filePaths: string[]) => void) | undefined;
  onRemoveFile?: ((filePath: string) => void) | undefined;
  /** Only standalone chat renders the SSH file browser affordance. */
  isStandaloneChat?: boolean | undefined;
  autoFocus?: boolean | undefined;
  disabled?: boolean | undefined;
  emptyState: { heading: string; body: string };
  /** Tool badges published by the host runtime; details stay collapsed. */
  toolEvents?: ChatTurnToolEvent[] | undefined;
  compact?: boolean | undefined;
  placeholder?: string | undefined;
  externalValue?: string | undefined;
  onExternalValueConsumed?: (() => void) | undefined;
  draft: string;
  onDraftChange: (next: string) => void;
  /** Phase 34 D-07: agent identity lookup forwarded to the transcript. */
  agentDirectory?: Map<string, { agentId: string; name: string; role: string; isLead: boolean; color: string }> | undefined;
  agentStatuses?: Map<string, AgentRunStatus> | undefined;
  onStopAgent?: ((agentId: string) => void) | undefined;
  /** 261126-rfx: standalone SSH browser must resolve config from the host's DB, not defaultDb. */
  db?: TaskPlannerDatabase | undefined;
  /** 37-08 D-13: retry one assignment attempt from a persisted report bubble. */
  onRetryAgent?: ((assignmentId: string) => void) | undefined;
  /** Phase 34 D-08: lead-first `@agent` suggestions for the composer. */
  agentMentionOptions?: Array<{ id: string; name: string; role: string; isLead: boolean }> | undefined;
}

/**
 * Statuses that mean "the model is producing output". `awaiting-approval` is deliberately
 * excluded: D-22 makes the approval card the wait state, so no spinner/streaming bubble renders.
 */
const ACTIVE_STAGES = new Set<ChatTurnStatus>([
  'preparing',
  'tool',
  'streaming',
  'synthesizing',
]);

function stagedStageFor(status: ChatTurnStatus): StagedLoadingStage | null {
  switch (status) {
    case 'preparing':
      return 'preparing';
    case 'tool':
      return 'tool';
    case 'streaming':
      return 'streaming';
    case 'synthesizing':
      return 'synthesizing';
    // D-22: the approval card IS the wait state; a staged loader here would read as a spinner.
    default:
      return null;
  }
}

/**
 * One badge per tool call: the loop publishes `call` (with args) and then `result` (with output)
 * under the same id, so hosts may forward both without rendering two badges.
 */
function mergeToolEvents(events: ChatTurnToolEvent[]): ChatTurnToolEvent[] {
  const byId = new Map<string, ChatTurnToolEvent>();
  for (const event of events) {
    const previous = byId.get(event.id);
    byId.set(event.id, { ...previous, ...event });
  }
  return [...byId.values()];
}

const ARTIFACT_DETAIL_CAP = 2000;
// Module-level so their identity is stable: `TranscriptSearchBar` memoises on these.
const transcriptRowText = (msg: ChatMessage): string => msg.content;
const transcriptRowId = (msg: ChatMessage): string => msg.id;
const isArtifactToolName = (name: string) => name === 'get_artifact' || name === 'patch_artifact_section';

/** Collapsed-by-default tool badge. Raw arguments/output never auto-expand (D-04). */
const ToolEventBadge: React.FC<{ event: ChatTurnToolEvent; extension?: React.ReactNode }> = ({ event, extension }) => {
  const { token } = useAntdToken();
  const [expanded, setExpanded] = useState(false);
  const detailsId = `tool-event-${event.id.replace(/[^A-Za-z0-9_-]/g, '-')}`;

  return (
    <div style={{ marginBottom: 8 }} data-tool-call-id={event.id}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded((prev) => !prev)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 'var(--gap-4)',
          padding: '4px 8px',
          fontSize: 'var(--font-size-small)',
          background: token.colorFillAlter,
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: 'var(--radius-control)',
          cursor: 'pointer',
          color: token.colorTextSecondary,
        }}
      >
        {event.phase === 'result' ? (
          <CheckCircleOutlined style={{ color: token.colorSuccess }} />
        ) : (
          <SyncOutlined spin style={{ color: token.colorPrimary }} />
        )}
        {`[Công cụ] ${event.name}`}
      </button>

      {expanded && (
        <div
          id={detailsId}
          className="chat-markdown-body"
          style={{
            marginTop: 4,
            padding: '8px 16px',
            fontSize: 'var(--font-size-small)',
            lineHeight: 1.5,
            background: token.colorFillAlter,
            borderRadius: 'var(--radius-control)',
            wordBreak: 'break-word',
            maxHeight: 240,
            overflowY: 'auto',
          }}
        >
          {event.args && (
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
                Tham số
              </Typography.Text>
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 'var(--font-size-small)' }}>{event.args}</pre>
            </div>
          )}
          <div
            dangerouslySetInnerHTML={{
              // T-27-08: an artifact read can be a whole document; the badge shows a bounded
              // preview while the model still receives the untouched tool result.
              __html: renderSafeMarkdown(
                isArtifactToolName(event.name) && (event.result ?? '').length > ARTIFACT_DETAIL_CAP
                  ? `${(event.result ?? '').slice(0, ARTIFACT_DETAIL_CAP)}\n\n… (đã rút gọn hiển thị, kết quả đầy đủ vẫn được gửi cho mô hình)`
                  : event.result ?? 'Chưa có kết quả công cụ.'
              ),
            }}
          />
        </div>
      )}
      {extension}
    </div>
  );
};

/**
 * The one chat surface both hosts render. Purely presentational: it never
 * constructs a runtime, never calls the orchestrator, never composes prompts.
 */
export const AiChatWidget: React.FC<AiChatWidgetProps> = ({
  scope,
  messages,
  turn,
  onSubmit,
  onStop,
  onResolveApproval,
  artifactApprovalState,
  artifactDecision,
  toolEventExtensions,
  onRetry,
  error,
  toolbox,
  quickPrompts,
  onClearThread,
  onClearAllHistory,
  onOpenSettings,
  messageListExtensions,
  transcriptExtensions,
  statusExtensions,
  headerSlot,
  attachedFiles,
  onAttachFile,
  onAttachFiles,
  onRemoveFile,
  isStandaloneChat = false,
  db,
  autoFocus,
  disabled,
  emptyState,
  toolEvents,
  compact,
  placeholder,
  externalValue,
  onExternalValueConsumed,
  draft,
  onDraftChange,
  agentDirectory,
  agentStatuses,
  onStopAgent,
  onRetryAgent,
  agentMentionOptions,
}) => {
  const { token } = useAntdToken();
  const isTurnActive = ACTIVE_STAGES.has(turn.status);
  // D-03: derive compact from the space the host actually gives us, so narrow hosts
  // (drawer at 320px, a squeezed step panel) collapse instead of overflowing. An explicit
  // `compact` prop still wins — it lets a host state the answer without measuring.
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [measuredNarrow, setMeasuredNarrow] = useState(false);
  const [toolActivityExpanded, setToolActivityExpanded] = useState(false);
  // Q1a: find-in-transcript state lives here, above the list on purpose — the list root is both
  // the scroll container and the IntersectionObserver root, so a search bar inside it would join
  // the visible-rows math.
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchId, setSearchMatchId] = useState<string | null>(null);
  const toolActivityId = `tool-activity-${scope.scopeKey.replace(/[^A-Za-z0-9]/g, '-')}`;
  const resolvedCompact = compact ?? measuredNarrow;

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      // Below 680px the full control bar cannot fit without clipping model selector (UI-SPEC §1).
      setMeasuredNarrow(width > 0 && width < 680);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const stagedStage = stagedStageFor(turn.status);
  const announcement = [
    turn.pendingApproval
      ? `Đang chờ phê duyệt${(turn.queuedCount ?? 0) > 0 ? ' — tin sẽ gửi sau khi bạn xử lý card' : ''}`
      : null,
    (turn.queuedCount ?? 0) > 0 ? `${turn.queuedCount} lượt đang xếp hàng` : null,
    !turn.pendingApproval && turn.streamingStatusLabel && isTurnActive
      ? turn.streamingStatusLabel
      : null,
  ]
    .filter(Boolean)
    .join(' — ') || null;
  const awaitingApproval = turn.status === 'awaiting-approval';
  const showQuickPrompts = messages.length === 0 && !error && !isTurnActive && !awaitingApproval;
  const mergedToolEvents = useMemo(() => mergeToolEvents(toolEvents ?? []), [toolEvents]);
  // The in-flight tool name comes from the newest tool event; approval's own copy wins while parked.
  const activeToolName =
    turn.pendingApproval?.toolName ?? mergedToolEvents[mergedToolEvents.length - 1]?.name ?? null;

  return (
    <div
      ref={hostRef}
      data-testid="ai-chat-widget"
      data-scope-key={scope.scopeKey}
      data-compact={resolvedCompact ? 'true' : 'false'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: token.colorBgContainer,
      }}
    >
      {/* D-25: an empty label means the host already renders its own title bar (team workspace),
          so this header would only duplicate it. Status tags go with it — the host shows them. */}
      {scope.label !== '' && (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          // R3-M1: at 375px the tag row cannot share the line with the title, so the header wraps
          // instead of letting the tags overlap the label.
          flexWrap: 'wrap',
          gap: 'var(--gap-8)',
          padding: '8px 16px',
          fontWeight: 600,
          fontSize: 14,
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <Typography.Text
          strong
          style={{
            fontSize: 14,
            // R3-M1: without minWidth the flex item refuses to shrink below its text and the
            // tag row (which may not shrink either) lands on top of it.
            minWidth: 0,
            // R4-L4: `1 1 auto` leaves the title at its content width when the tag row wraps;
            // `1 1 0px` lets it claim the whole line so the wrapped tag row starts flush right.
            flex: '1 1 0px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {scope.label}
        </Typography.Text>
        {/* R2-M1: the tag row must wrap — a parked approval plus a queue chip overflowed the
            drawer header at 1024/768/375. Plain markup: one live region below announces state
            (R2-L2) so a screen reader never reads the same change twice. */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: 'var(--gap-4)',
            // R4-L4: `marginLeft:auto` pins a wrapped row to the right edge, but it cannot when
            // the row is WIDER than the header (768: 146.25 > 133, right gap -13.25). So the row
            // may shrink; its own `flexWrap` then moves the chips to a second line inside it and
            // `justifyContent:flex-end` keeps the visible chips flush right. minWidth:0 is what
            // lets a flex item shrink below its content width.
            flexShrink: 1,
            minWidth: 0,
            marginLeft: 'auto',
          }}
        >
          {turn.status === 'tool-limit' && (
            <Tag color="default" icon={<StopOutlined />} style={{ margin: 0, fontSize: 'var(--font-size-small)' }}>
              Đã dừng thu thập bằng chứng
            </Tag>
          )}
          {turn.pendingApproval && (
            <Tag color="warning" style={{ margin: 0, fontSize: 'var(--font-size-small)' }}>
              Chờ phê duyệt
            </Tag>
          )}
          {(turn.queuedCount ?? 0) > 0 && (
            <Tag
              color="default"
              style={{ margin: 0, fontSize: 'var(--font-size-small)' }}
              title={`${turn.queuedCount} lượt đang xếp hàng`}
              aria-label={`${turn.queuedCount} lượt đang xếp hàng`}
            >
              {turn.pendingApproval
                ? `+${turn.queuedCount}`
                : `Đang xếp hàng · ${turn.queuedCount} lượt`}
            </Tag>
          )}
          {isTurnActive && turn.streamingStatusLabel && !turn.pendingApproval && (
            <Tag color="processing" style={{ margin: 0, fontSize: 'var(--font-size-small)' }}>
              {turn.streamingStatusLabel}
            </Tag>
          )}
        </div>
      </div>
      )}

      {/* R3-L2: the ONE live region. The visible staged loader and the tag row stay plain
          markup, so a screen reader hears each state change once, not twice. */}
      {announcement && (
        <div
          role="status"
          aria-live="polite"
          data-testid="ai-turn-status-live"
          style={{
            // R5-L1: the live region is announced, not read. Without sr-only it painted a
            // second copy of the tag row / bubble label on screen (UIUX round 5). Same
            // geometry as src/components/common/AriaLiveRegion.tsx.
            position: 'absolute',
            width: 1,
            height: 1,
            padding: 0,
            margin: -1,
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0,
          }}
        >
          {announcement}
        </div>
      )}

      <ChatTabToolbox
        activeTabId={scope.scopeKey}
        compact={resolvedCompact}
        selectedModel={toolbox.selectedModel ?? ''}
        availableModels={toolbox.availableModels ?? []}
        {...(toolbox.onModelChange ? { onModelChange: toolbox.onModelChange } : {})}
        {...(toolbox.onRefreshModels ? { onRefreshModels: toolbox.onRefreshModels } : {})}
        {...(toolbox.isRefreshingModels !== undefined
          ? { isRefreshingModels: toolbox.isRefreshingModels }
          : {})}
        mcpEnabled={toolbox.mcpEnabled}
        onToggleMcpEnabled={toolbox.onToggleMcpEnabled}
        {...(toolbox.mcpServers ? { mcpServers: toolbox.mcpServers } : {})}
        {...(toolbox.onToggleMcpServer ? { onToggleMcpServer: toolbox.onToggleMcpServer } : {})}
        {...(toolbox.onToggleAllMcpServers
          ? { onToggleAllMcpServers: toolbox.onToggleAllMcpServers }
          : {})}
        {...(toolbox.onOpenMcpSettings ? { onOpenMcpSettings: toolbox.onOpenMcpSettings } : {})}
        {...(toolbox.onOpenOracleSettings ? { onOpenOracleSettings: toolbox.onOpenOracleSettings } : {})}
        {...(toolbox.oracleToolEnabled !== undefined ? { oracleToolEnabled: toolbox.oracleToolEnabled } : {})}
        {...(toolbox.onOpenSshFsSettings ? { onOpenSshFsSettings: toolbox.onOpenSshFsSettings } : {})}
        {...(toolbox.sshFsToolEnabled !== undefined ? { sshFsToolEnabled: toolbox.sshFsToolEnabled } : {})}
        onClearContext={onClearThread}
      />

      {headerSlot}

      {messages.length > 0 && (
        <TranscriptSearchBar
          rows={messages}
          getText={transcriptRowText}
          getId={transcriptRowId}
          value={searchQuery}
          activeMatchId={searchMatchId}
          onQueryChange={(next) => { setSearchQuery(next); setSearchMatchId(null); }}
          onActiveMatchChange={setSearchMatchId}
        />
      )}

      <ChatMessageList
        key={scope.scopeKey}
        messages={messages}
        streamingText={turn.status === 'tool-limit' ? '' : turn.streamingText}
        isStreaming={isTurnActive}
        streamingStatus={turn.streamingStatusLabel}
        error={error?.message ?? null}
        onOpenSettings={onOpenSettings}
        onRetry={onRetry}
        // MutationApprovalCard below is the sole approval renderer (T-25.3-27):
        // pendingConfirmation/onConfirmAction are deliberately not passed here.
        emptyState={emptyState}
        {...(messageListExtensions ?? {})}
        {...(agentDirectory ? { agentDirectory } : {})}
        {...(agentStatuses ? { agentStatuses } : {})}
        {...(onStopAgent ? { onStopAgent } : {})}
        {...(onRetryAgent ? { onRetryAgent } : {})}
        searchQuery={searchQuery}
        activeMatchMessageId={searchMatchId}
      />

      {transcriptExtensions}

      {mergedToolEvents.length > 0 && (
        <div style={{ padding: '0 16px' }}>
          {mergedToolEvents.length > 1 ? (
            <>
              <button
                type="button"
                aria-expanded={toolActivityExpanded}
                aria-controls={toolActivityId}
                onClick={() => setToolActivityExpanded((prev) => !prev)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--gap-8)',
                  minHeight: 32,
                  marginBottom: 4,
                  padding: '4px 8px',
                  fontSize: 'var(--font-size-small)',
                  color: token.colorTextSecondary,
                  background: token.colorFillAlter,
                  border: `1px solid ${token.colorBorderSecondary}`,
                  borderRadius: 'var(--radius-control)',
                  cursor: 'pointer',
                }}
              >
                <span>{mergedToolEvents.length} công cụ đã gọi</span>
                <span>{toolActivityExpanded ? 'Thu gọn' : 'Xem chi tiết'}</span>
              </button>
              <div
                id={toolActivityId}
                role="group"
                aria-label="Hoạt động công cụ"
                style={{ maxHeight: 160, overflowY: 'auto', overscrollBehavior: 'contain' }}
              >
                {(toolActivityExpanded ? mergedToolEvents : mergedToolEvents.slice(-1)).map((event) => (
                  <ToolEventBadge key={event.id} event={event} {...(toolEventExtensions?.[event.id] ? { extension: toolEventExtensions[event.id] } : {})} />
                ))}
              </div>
            </>
          ) : (
            mergedToolEvents.map((event) => (
              <ToolEventBadge key={event.id} event={event} {...(toolEventExtensions?.[event.id] ? { extension: toolEventExtensions[event.id] } : {})} />
            ))
          )}
        </div>
      )}

      {turn.status === 'tool-limit' && (
        <div style={{ padding: '0 16px' }}>
          <Alert
            type="warning"
            showIcon
            title={turn.toolLimitRounds != null
              ? formatToolLimitMessage(turn.toolLimitRounds)
              : TOOL_LIMIT_UNCAPPED_MESSAGE}
            action={<Button size="small" onClick={onRetry}>Thử lại</Button>}
          />
        </div>
      )}

      {stagedStage && (
        <div style={{ padding: '0 16px' }}>
          <StagedLoadingIndicator
            stage={stagedStage}
            {...(activeToolName ? { toolName: activeToolName } : {})}
            toolPhase="call"
          />
        </div>
      )}

      {turn.pendingApproval && (
        <div style={{ padding: '0 16px' }}>
          {turn.pendingApproval.patch ? (
            <PatchDiffApprovalCard patch={turn.pendingApproval.patch} {...artifactApprovalState}
              {...(artifactDecision ? { decision: artifactDecision } : {})}
              onApprove={() => onResolveApproval(true, turn.approvalAgentId)} onReject={() => onResolveApproval(false, turn.approvalAgentId)} />
          ) : (
            <MutationApprovalCard
              toolName={turn.pendingApproval.toolName}
              summary={turn.pendingApproval.summary}
              onApprove={() => onResolveApproval(true, turn.approvalAgentId)}
              onReject={() => onResolveApproval(false, turn.approvalAgentId)}
            />
          )}
        </div>
      )}

      {showQuickPrompts && quickPrompts.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--gap-8)',
            padding: '8px 16px',
            justifyContent: 'center',
          }}
        >
          {quickPrompts.map((prompt) => (
            <button
              key={prompt.id}
              type="button"
              onClick={() => onSubmit(prompt.prompt)}
              style={{
                padding: '4px 8px',
                fontSize: 'var(--font-size-small)',
                color: token.colorPrimary,
                background: token.colorFillAlter,
                border: `1px solid ${token.colorPrimaryBorder}`,
                borderRadius: 16,
                cursor: 'pointer',
              }}
            >
              {prompt.label}
            </button>
          ))}
        </div>
      )}

      {statusExtensions}

      <ChatInputBar
        onSubmit={onSubmit}
        onClear={onClearThread}
        {...(onClearAllHistory ? { onClearAll: onClearAllHistory } : {})}
        onStop={onStop}
        isStreaming={isTurnActive}
        {...(placeholder !== undefined ? { placeholder } : {})}
        {...(autoFocus !== undefined ? { autoFocus } : {})}
        // Approval is answerable two ways: the card buttons, or typing yes/no (the placeholder
        // says so and `handleSendTurn` intercepts it). Disabling the composer here made the
        // typed path unreachable.
        disabled={disabled}
        {...(attachedFiles ? { attachedFiles } : {})}
        {...(onAttachFile ? { onAttachFile } : {})}
        {...(onAttachFiles ? { onAttachFiles } : {})}
        {...(onRemoveFile ? { onRemoveFile } : {})}
        {...(db ? { db } : {})}
        isStandaloneChat={isStandaloneChat}
        {...(externalValue !== undefined ? { externalValue } : {})}
        {...(onExternalValueConsumed ? { onExternalValueConsumed } : {})}
        value={draft}
        onValueChange={onDraftChange}
        {...(agentMentionOptions ? { agentOptions: agentMentionOptions } : {})}
      />
    </div>
  );
};

export default AiChatWidget;
