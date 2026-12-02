import React, { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import { useAntdToken, useMessage, useTaskMateModal } from '../ui';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import type {
  ChatScopeType,
  ChatThread,
  ChatMessage,
} from '../../types/models';
import { generateId } from '../../utils/uuid';
import {
  buildScopeKey,
  createOrGetThread,
  saveMessage,
  getMessagesByThreadId,
  clearThreadMessages,
  clearAllChatHistory,
  updateChatMessageGrounding,
} from '../../db/repositories/chatRepo';
import {
  getNineRouterApiKey,
  getNineRouterConfig,
  fetchAvailableModels,
} from '../../services/ai/nineRouterTokenService';
import {
  buildItemContextPrompt,
  buildGlobalContextPrompt,
  serializeDocumentContext,
  serializeRemoteContext,
  type RemoteContextAnchor,
  extractMentionedEntityIds,
} from '../../services/ai/contextGrounding';
import { deriveRemoteTargetUuid } from '../../utils/remoteTarget';
import { useLayoutStore } from '../../workbench/store/layoutStore';
import type { RemoteToolTarget } from '../../types/sshFsTool';
import {
  RemoteCitationChips,
  parseRemoteCitationRefs,
  type RemoteCitationRef,
} from './RemoteCitationChips';
import { getSshConfigById } from '../../services/sshService';
import {
  type AiToolDefinition,
  describeToolMutationWithContext,
} from '../../services/ai/aiTools';
import { runAiOrchestratorLoop } from '../../services/ai/aiOrchestratorLoop';
import { getGraphitiSkillSegment } from '../../services/ai/graphitiRules';
import {
  getMcpServers,
  toggleMcpServer,
  setGatedMcpServersEnabled,
  type McpServerConfig,
} from '../../services/ai/mcpClient';
import { launchClaudeTerminal } from '../../services/ai/claudeCliService';
import { updateTask, getTask } from '../../db/repositories/taskRepo';
import { createNote } from '../../db/repositories/noteRepo';
import { getChangeRequest } from '../../db/repositories/changeRequestRepo';
import { getSystem } from '../../db/repositories/systemRepo';
import { getGlobalConventions, loadMultiRepoConventions } from '../../services/conventionService';
import { buildConventionsSegment } from '../../services/ai/conventionsSegment';
import { getTodayDateString } from '../../utils/date';
import dayjs from 'dayjs';
import { ChatHeader } from './ChatHeader';
import { ScopePickerModal } from './ScopePickerModal';
import { QuickPreviewDrawer } from '../notes/QuickPreviewDrawer';
import { AIDebugModal } from './AIDebugModal';
import { AITaskPlannerInstructionsModal } from './AITaskPlannerInstructionsModal';
import { McpSettingsModal } from './McpSettingsModal';
import { OracleSqlclSettingsModal } from './OracleSqlclSettingsModal';
import { getOracleToolConfig } from '../../services/ai/oracleSqlclService';
import { SshFsSettingsModal } from './SshFsSettingsModal';
import { getSshFsToolConfig } from '../../services/ai/sshFsToolService';
import { logAiChatError } from './aiChatDiagnostics';
import { aiDebugService } from '../../services/ai/aiDebugService';
import { APP_NAME } from '../../constants/app';
import { useAIChat } from '../../context/AIChatContext';
import { openAiPopout } from '../../utils/aiPopout';
import {
  sendDesktopNotification,
  isNotificationPermissionGranted,
  requestNotificationPermission,
} from '../../utils/desktopNotification';
import { NotificationDeepLink } from '../../utils/notificationDeepLink';
import { useOptionalKnowledgeConfig } from '../../services/knowledge/knowledgeConfig';
import {
  executeSynthesizeFromStoredEvidence as synthesizeFromStoredEvidence,
  createDefaultGroundedTurnDeps,
} from '../../services/ai/groundedTurnDeps';
import type {
  ChatMessageGrounding,
  PersistedCitation,
  PersistedEntityRef,
} from '../../services/ai/groundedAnswerSchemas';
import {
  KNOWLEDGE_SERVER_EMPTY_NOTICE,
  detectKnowledgeToolOutcome,
} from '../../services/ai/knowledgeOutcome';
import { ScopeChipsBar, hasMeaningfulRoutedScope } from './grounded/ScopeChipsBar';
import type { GroundedAnswerCardCallbacks } from './ChatMessageBubble';
import { ChatTabBar, tabStatusFor, type ChatTabItem } from './ChatTabBar';
import { useTabRuntimes } from './runtime/useTabRuntimes';
import { createHostAbortController, conversationKeyForTab } from './runtime/tabRuntimes';
import {
  EMPTY_UI_SIGNAL,
  acquireSharedRegistry,
  isTurnAbortedError,
  type Outcome,
  type TurnSlot,
} from './runtime/conversationRuntimeRegistry';
import type {
  ChatTurnRequest,
  ChatTurnRuntime,
  ChatTurnRuntimeDeps,
  ChatTurnStatus,
} from './runtime/chatTurnRuntime';
import { capToolEvents } from './runtime/toolTaskStore';
import { buildTurn, MissingApiKeyError } from './runtime/turnAdapter';
import { STANDALONE_ANALYSIS_PROMPT_SEGMENT } from './runtime/turnPrompt';
import { AiChatWidget } from './AiChatWidget';
import { InterruptedBanner } from './InterruptedBanner';
import { subscribeAIChatSync } from '../../services/ai/aiSyncChannel';
import {
  listTabsByScope,
  getOrCreateActiveChatTab,
  createChatTab,
  setActiveTab,
  updateChatTab,
  clearChatTabCheckpointIfOwned,
  deleteChatTab,
} from '../../db/repositories/chatTabRepo';
import type { ChatTab, ChatTabCheckpoint } from '../../types/models';
import { turnStatusForPaint, type TabRuntimeErrorCode, type TabRuntimePatch, type TabRuntimeStatus } from './runtime/tabTypes';
import { stageLabelFor } from './runtime/useChatTurn';
import { assertConversationScope, isConversationScopeType, TURN_OWNER_MISMATCH } from './runtime/turnOwner';
import { aiTurnManager, ACTIVE_AI_STATUSES } from '../../services/ai/aiTurnManager';
import { cancelToolCall } from '../../services/sshService';

import {
  isModelAllowed,
  type TelegramDevicePolicy,
} from '../../services/telegram/telegramDevicePolicy';

// The conversation-keyed registry outlives a drawer mount. It is owned by the shared
// acquire() seam (one registry per db); the drawer only holds view aliases.
const globalHostAbortMap = new Map<string, AbortController>();

/** A prelude that refused the turn (e.g. no API key) and already painted its own card. */
class RefusedSendError extends Error {
  constructor() {
    super('SEND_REFUSED');
    this.name = 'RefusedSendError';
  }
}
/**
 * Running tool call ids per tab. Registry owns liveness; this map is only an index so the
 * explicit Stop path can address every live tool by its real model call id. Entries are
 * removed on `result`/`abort` and on Stop, so repeated clicks are idempotent.
 */
const globalRunningToolIds = new Map<string, Set<string>>();

/** Runtime turn status → drawer tab badge status. */
export const TURN_STATUS_TO_TAB: Record<ChatTurnStatus, TabRuntimeStatus> = {
  idle: 'idle',
  preparing: 'processing',
  streaming: 'processing',
  tool: 'processing',
  synthesizing: 'processing',
  'awaiting-approval': 'processing',
  complete: 'idle',
  'tool-limit': 'idle',
  error: 'error',
  aborted: 'idle',
};

/** Debug log wants the parsed arguments; a malformed payload must not break the turn. */
function tryParseToolArgs(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const AI_CHAT_WIDTH_KEY = 'planner:ai_chat_width';
export const AI_AUTO_APPROVE_MUTATIONS_KEY = 'planner:ai_auto_approve_mutations';
export const AI_TAB_ANALYSIS_MODES_KEY = 'planner:ai_tab_analysis_modes';

/**
 * Paths attached through the SSH file browser are the only file references available to the AI.
 * File content enters the prompt only through the SSH FS tools, which sanitize it before wrapping
 * it in a delimited prompt section. Pinned as a constant so tests can assert the prompt contract
 * without rendering the whole drawer.
 */
export const REFERENCED_FILES_HINT =
  'TaskMate does not read file content itself. Only the exact SSH remote paths above are known to the AI. ' +
  'To use a file’s content, call the SSH FS tools ssh_attached_file_info, ssh_attached_file_search and ssh_attached_file_read with the exact path from the block above. ' +
  'Their returned content is sanitized before it enters this chat. ' +
  'Do not claim to have read, or ask for, file content that the tools did not provide. ' +
  'SSH FS tools are the only file reading path.';

/** Pure formatter for the single `<referenced_files>` block shared by both prompt branches. */
export function buildReferencedFilesPrompt(paths: readonly string[]): string {
  if (paths.length === 0) return '';
  const filesList = paths.map((filePath) => `- \`${filePath}\``).join('\n');
  return `<referenced_files>\n[Attached Files (SSH remote paths)]:\nThe following SSH remote paths are attached to this chat session:\n${filesList}\n${REFERENCED_FILES_HINT}\n</referenced_files>`;
}

/** Pure standalone system prompt; an empty block leaves the legacy prompt byte-identical. */
export function buildStandaloneSystemPrompt(params: {
  todayStr: string;
  weekday: string;
  time: string;
  graphitiSkillSegment: string;
  referencedFilesBlock: string;
}): string {
  const { todayStr, weekday, time, graphitiSkillSegment, referencedFilesBlock } = params;
  return `You are an expert AI assistant embedded inside ${APP_NAME}.
Current Date: ${todayStr} (${weekday}). Time: ${time}.

AVAILABLE CAPABILITIES:
- Knowledge retrieval with \`retrieve_knowledge\`, \`search_knowledge_base\` and \`get_document_details\`.
- Artifact generation with \`generate_file\`, \`generate_pptx\` and \`generate_image\`.
- Read-only MCP, Graphiti, Oracle and SSH tools when configured. No TaskMate task, change request, allocation, timer or note mutation tools are available here.
- Turns older than the current context window: use \`search_chat_history\` to find them and \`read_chat_turn\` to read the full text. Never guess their content.

CRITICAL ANTI-HALLUCINATION RULES:
1. NEVER GUESS, ASSUME, OR INVENT DATA.
2. When breaking down goals or proposing steps, output clear actionable bullet points.
3. DIAGRAMS & FLOWCHARTS: When the user asks for a flowchart, workflow diagram, sequence diagram, architecture chart, or visual representation, or when visualizing processes/hierarchies, you CAN and SHOULD generate Mermaid.js code blocks using \`\`\`mermaid syntax (e.g. flowchart TD, sequenceDiagram, classDiagram, graph LR, etc.). ${APP_NAME} will automatically render interactive diagrams from these blocks.
9. ILLUSTRATED DOCUMENTS: When the user asks for a DOCX/PPTX with pictures or diagrams, use \`generate_image\` (and/or write \`\`\`mermaid blocks) and \`generate_file\`/\`generate_pptx\` as needed. Embed the returned image markdown \`![alt](data:...)\` into the document content. If \`generate_image\` is unavailable or fails, write raw SVG in a \`\`\`svg block into content/markdownContent (use \`generate_file\` or \`generate_pptx\`); TaskMate sanitizes and rasterizes SVG to PNG. Do not retry the image tool repeatedly when the capability is clearly absent. Never just describe the document in prose.
${graphitiSkillSegment}${STANDALONE_ANALYSIS_PROMPT_SEGMENT}${referencedFilesBlock ? `\n\n${referencedFilesBlock}` : ''}`;
}

/** Target subsystem ids of the scope's CR — the repo conventions set for a turn. */
async function scopeTargetSystemIds(
  scope: ActiveScope,
  db: TaskPlannerDatabase
): Promise<string[]> {
  if (scope.type === 'task' && scope.id) {
    const task = await getTask(scope.id, db);
    const cr = task?.crId ? await getChangeRequest(task.crId, db) : undefined;
    return cr ? cr.targets.map((t) => t.systemId) : [];
  }
  if (scope.type === 'cr' && scope.id) {
    const cr = await getChangeRequest(scope.id, db);
    return cr ? cr.targets.map((t) => t.systemId) : [];
  }
  return [];
}

/**
 * Grounding block for the active scope. Runs INSIDE the turn slot (DB reads), and keeps HEAD's
 * swallow-and-log: a transient grounding failure degrades the prompt, never blocks the turn.
 */
export async function resolveTurnSystemInstruction(
  scope: ActiveScope,
  db: TaskPlannerDatabase,
  charLimit: number | undefined,
  attachedPaths: readonly string[] | null,
  remoteTarget: RemoteToolTarget | null
): Promise<string> {
  try {
    if (scope.type === 'global' || !scope.id) return await buildGlobalContextPrompt(db);
    if (scope.type === 'task') {
      const task = await getTask(scope.id, db);
      if (!task) return '';
      return await buildItemContextPrompt({ entityType: 'task', item: task, db, charLimit });
    }
    if (scope.type === 'cr') {
      const cr = await getChangeRequest(scope.id, db);
      if (!cr) return '';
      return await buildItemContextPrompt({ entityType: 'cr', item: cr, db, charLimit });
    }
    if (scope.type === 'system') {
      const system = await getSystem(scope.id, db);
      if (!system) return '';
      return await buildItemContextPrompt({ entityType: 'system', item: system, db, charLimit });
    }
    if (scope.type === 'document') {
      const note = db.notes ? await db.notes.get(scope.id) : null;
      return note ? serializeDocumentContext(note) : '';
    }
    if (scope.type === 'remote' && remoteTarget) {
      // Phase 47 D-07: remote is its own bounded shape — target identity + attached path:line
      // anchors — never cast into Task/System. Read-only leaves are data.
      const remoteAnchors: RemoteContextAnchor[] = (attachedPaths ?? [])
        .filter((path) => typeof path === 'string' && path.trim().length > 0)
        .map((path) => ({ relativeFilePath: path, startLine: 0, endLine: 0 }));
      return serializeRemoteContext({
        ...remoteTarget,
        ...(remoteAnchors.length > 0 ? { anchors: remoteAnchors } : {}),
        charLimit,
      });
    }
    return '';
  } catch (err) {
    logAiChatError('Context grounding resolution error', err);
    return '';
  }
}

/** Mentioned-entity grounding blocks. HEAD skips standalone turns entirely (caller guards). */
export async function resolveTurnMentionedContexts(
  mentioned: ReturnType<typeof extractMentionedEntityIds> | null,
  scope: ActiveScope,
  db: TaskPlannerDatabase,
  charLimit: number | undefined
): Promise<string[]> {
  if (!mentioned) return [];
  const out: string[] = [];
  for (const taskId of mentioned.taskIds) {
    if (scope.type === 'task' && scope.id === taskId) continue;
    try {
      const task = await getTask(taskId, db);
      if (task) {
        out.push(await buildItemContextPrompt({ entityType: 'task', item: task, db, charLimit }));
      }
    } catch (err) {
      logAiChatError(`Grounding error for task ${taskId}`, err);
    }
  }
  for (const crId of mentioned.crIds) {
    if (scope.type === 'cr' && scope.id === crId) continue;
    try {
      const cr = await getChangeRequest(crId, db);
      if (cr) {
        out.push(await buildItemContextPrompt({ entityType: 'cr', item: cr, db, charLimit }));
      }
    } catch (err) {
      logAiChatError(`Grounding error for CR ${crId}`, err);
    }
  }
  for (const systemId of mentioned.systemIds) {
    if (scope.type === 'system' && scope.id === systemId) continue;
    try {
      const system = await getSystem(systemId, db);
      if (system) {
        out.push(await buildItemContextPrompt({ entityType: 'system', item: system, db, charLimit }));
      }
    } catch (err) {
      logAiChatError(`Grounding error for system ${systemId}`, err);
    }
  }
  return out;
}

/** Global + repo conventions block. Throws are the caller's (adapter/shell) to swallow. */
export async function resolveTurnConventions(
  scope: ActiveScope,
  db: TaskPlannerDatabase
): Promise<string> {
  const globalConvText = await getGlobalConventions(db).catch(() => '');
  const systemIds = await scopeTargetSystemIds(scope, db);
  const repoConvs = systemIds.length > 0 ? await loadMultiRepoConventions(systemIds, db) : [];
  return buildConventionsSegment({
    global: globalConvText,
    repos: repoConvs.map((r) => ({
      systemCode: r.systemCode,
      systemName: r.systemName,
      ...(r.repoPath ? { repoPath: r.repoPath } : {}),
      content: r.content,
    })),
  });
}

const DRAWER_QUICK_PROMPTS = [
  { id: 'plan-today', label: 'Lập kế hoạch hôm nay', prompt: 'Lập kế hoạch công việc hôm nay' },
  { id: 'status', label: 'Báo cáo tiến độ', prompt: 'Báo cáo tiến độ hiện tại' },
  { id: 'overdue', label: 'Tác vụ quá hạn', prompt: 'Kiểm tra các tác vụ quá hạn' },
  { id: 'help', label: 'Hướng dẫn sử dụng', prompt: 'Hướng dẫn sử dụng trợ lý AI và các lệnh' },
];
export const STANDALONE_QUICK_PROMPTS = [
  { id: 'explain-code', label: 'Giải thích mã', prompt: 'Giải thích mã này' },
  { id: 'lookup-docs', label: 'Tra cứu tài liệu', prompt: 'Tra cứu tài liệu liên quan' },
];
export const STANDALONE_EMPTY_STATE = {
  heading: 'Chưa có hội thoại',
  body: 'Nhập tin nhắn bên dưới để bắt đầu. Enter để gửi, Shift+Enter để xuống dòng.',
};


export const DEFAULT_AI_CHAT_WIDTH = 380;
export const MIN_AI_CHAT_WIDTH = 320;
export const MAX_AI_CHAT_WIDTH = 650;

export interface ActiveScope {
  type: ChatScopeType;
  id?: string | undefined;
  title?: string | undefined;
}

export interface AIChatDrawerProps {
  open: boolean;
  onClose: () => void;
  isPinned?: boolean;
  onTogglePin?: (() => void) | undefined;
  activeScope?: ActiveScope;
  db?: TaskPlannerDatabase;
  width?: number;
  onWidthChange?: (width: number) => void;
  onOpenSettings?: (() => void) | undefined;
  isMobile?: boolean;
  onPopout?: (() => void) | undefined;
  isPopoutWindow?: boolean;
  isDockedPanel?: boolean;
  isStandaloneChat?: boolean;
  devicePolicy?: TelegramDevicePolicy | undefined;
  policyState?: 'unmanaged' | 'active' | 'blocked' | undefined;
}

export const AIChatDrawer: React.FC<AIChatDrawerProps> = ({
  open,
  onClose,
  isPinned = false,
  onTogglePin,
  activeScope: propScope,
  db = defaultDb,
  width: controlledWidth,
  onWidthChange,
  onOpenSettings,
  isMobile = false,
  onPopout,
  isPopoutWindow = false,
  isDockedPanel = false,
  isStandaloneChat = false,
  devicePolicy,
  policyState = 'unmanaged',
}) => {
  const appMessage = useMessage();
  const { modal, contextHolder } = useTaskMateModal();
  const { token } = useAntdToken();
  const {
    pendingPrompt, clearPendingPrompt, pendingDraft, clearPendingDraft, setCustomScope, registerActiveItem,
    focusRequest, clearFocusRequest,
  } = useAIChat();

  // Width management with drag-resize clamping
  const [internalWidth, setInternalWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return DEFAULT_AI_CHAT_WIDTH;
    try {
      const stored = localStorage.getItem(AI_CHAT_WIDTH_KEY);
      if (stored) {
        const parsed = parseInt(stored, 10);
        if (!isNaN(parsed)) {
          return Math.max(MIN_AI_CHAT_WIDTH, Math.min(MAX_AI_CHAT_WIDTH, parsed));
        }
      }
    } catch {}
    return DEFAULT_AI_CHAT_WIDTH;
  });

  const width = controlledWidth ?? internalWidth;

  const updateWidth = useCallback(
    (newWidth: number) => {
      const clamped = Math.max(MIN_AI_CHAT_WIDTH, Math.min(MAX_AI_CHAT_WIDTH, newWidth));
      setInternalWidth(clamped);
      try {
        localStorage.setItem(AI_CHAT_WIDTH_KEY, String(clamped));
      } catch {}
      onWidthChange?.(clamped);
    },
    [onWidthChange]
  );

  // Drag handle state
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(width);

  const handleMouseDown = (e: React.MouseEvent) => {
    isDraggingRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = width;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      // Moving left increases drawer width
      const delta = startXRef.current - moveEvent.clientX;
      updateWidth(startWidthRef.current + delta);
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Scope management: internal state, detachment, or picker selection
  const [internalScope, setInternalScope] = useState<ActiveScope | null>(() => propScope ?? null);
  const [isDetached, setIsDetached] = useState(false);
  const [scopeModalOpen, setScopeModalOpen] = useState(false);
  const [isDebugModalOpen, setIsDebugModalOpen] = useState(false);
  const [isInstructionsOpen, setIsInstructionsOpen] = useState(false);
  const [isMcpModalOpen, setIsMcpModalOpen] = useState(false);
  const [isOracleModalOpen, setIsOracleModalOpen] = useState(false);
  const [oracleToolEnabled, setOracleToolEnabled] = useState(false);
  const [isSshFsModalOpen, setIsSshFsModalOpen] = useState(false);
  const [sshFsToolEnabled, setSshFsToolEnabled] = useState(false);
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const knowledgeConfig = useOptionalKnowledgeConfig();

  // Grounded turn state & abort controller per turn (AI-SPEC §4b)
  const [activePreviewCitation, setActivePreviewCitation] = useState<PersistedCitation | null>(null);
  // Routed scope is per-tab like every other transient turn result: it is rendered above the
  // transcript, so a drawer-global value would show tab A's chips under tab B.
  const [routedScopeByTab, setRoutedScopeByTab] = useState<Record<string, ChatMessageGrounding['scope']>>({});
  // Keyed by the owning tab: one tab's pending clarification must never be consumed by another
  // tab's send (D-06/D-10) or rendered under another tab's transcript.
  const [clarifyByTab, setClarifyByTab] = useState<Record<string, {
    id: string;
    originalQuery: string;
    clarifyQuestion: string;
    turnCount: number;
  }>>({});
  const setTransientClarifyMessage = useCallback((
    tabId: string,
    value: { id: string; originalQuery: string; clarifyQuestion: string; turnCount: number } | null
  ) => {
    setClarifyByTab((prev) => {
      if (!value) {
        if (!(tabId in prev)) return prev;
        const next = { ...prev };
        delete next[tabId];
        return next;
      }
      return { ...prev, [tabId]: value };
    });
  }, []);

  // Reload MCP servers on open or change
  const reloadMcpServers = useCallback(async () => {
    try {
      // Dedicated Graphiti/SQL servers are configured in their own card; hide them here so the
      // chat panel never offers a toggle that would conflict with that configuration.
      const list = (await getMcpServers(db)).filter(
        (s) => s.id !== 'graphiti-banking' && s.id !== 'svng-source'
      );
      setMcpServers(list);
    } catch (err) {
      logAiChatError('Failed to load MCP servers', err);
    }
  }, [db]);

  useEffect(() => {
    if (open) {
      void reloadMcpServers();
    }
  }, [open, reloadMcpServers]);

  const reloadOracleConfig = useCallback(async () => {
    try {
      const cfg = await getOracleToolConfig(db);
      // Quick cz2: no global enable flag; the toolbox indicator reflects config readiness.
      setOracleToolEnabled(Boolean(cfg.sshConfigId && cfg.connectionString));
    } catch (err) {
      logAiChatError('Failed to load Oracle tool config', err);
    }
  }, [db]);

  const reloadSshFsConfig = useCallback(async () => {
    try {
      const cfg = await getSshFsToolConfig(db);
      // Quick cz2: no global enable flag; the toolbox indicator reflects config readiness.
      setSshFsToolEnabled(Boolean(cfg?.sshConfigId));
    } catch (err) {
      logAiChatError('Failed to load SSH File System tool config', err);
    }
  }, [db]);

  useEffect(() => {
    if (open) {
      void reloadOracleConfig();
      void reloadSshFsConfig();
    }
  }, [open, reloadOracleConfig, reloadSshFsConfig]);

  const handleToggleAllMcpServers = async (enabled: boolean) => {
    try {
      const next = await setGatedMcpServersEnabled(enabled, db);
      setMcpServers(next.filter((s) => s.id !== 'graphiti-banking' && s.id !== 'svng-source'));
      appMessage.success(enabled ? 'Đã bật toàn bộ máy chủ MCP' : 'Đã tắt toàn bộ máy chủ MCP');
    } catch (err: any) {
      appMessage.error(`Không thể đổi trạng thái MCP: ${err?.message || err}`);
    }
  };

  const handleToggleMcpServer = async (id: string, enabled: boolean) => {
    try {
      const next = await toggleMcpServer(id, enabled, db);
      setMcpServers(next);
      // The tab-level flag is NOT flipped here: `ChatTabToolbox` already does it when the
      // user enables a server, and doing it twice cancelled itself out (a stale closure read
      // the old value and flipped the freshly-enabled tab straight back off).
      appMessage.success(
        enabled ? 'Đã bật máy chủ MCP' : 'Đã tắt máy chủ MCP'
      );
    } catch (err: any) {
      appMessage.error(`Không thể đổi trạng thái MCP: ${err?.message || err}`);
    }
  };

  const handleAttachFile = (filePath: string) => {
    const current = tabRuntimesRef.current.get(activeTabId)?.references ?? [];
    if (current.includes(filePath)) return;
    tabRuntimesRef.current.patch(activeTabId, { references: [...current, filePath] });
  };

  const handleAttachFiles = (filePaths: string[]) => {
    const current = tabRuntimesRef.current.get(activeTabId)?.references ?? [];
    tabRuntimesRef.current.patch(activeTabId, {
      references: [...current, ...filePaths.filter((path) => !current.includes(path))],
    });
  };

  const handleRemoveFile = (filePath: string) => {
    const current = tabRuntimesRef.current.get(activeTabId)?.references ?? [];
    tabRuntimesRef.current.patch(activeTabId, { references: current.filter((p) => p !== filePath) });
  };

  // Sync propScope when it changes (unless user explicitly picked or detached)
  useEffect(() => {
    if (propScope) {
      setInternalScope(propScope);
      setIsDetached(false);
    }
  }, [propScope?.type, propScope?.id, propScope?.title]);

  // Request notification permission if not yet granted so completion alerts can be dispatched
  useEffect(() => {
    if (open) {
      void (async () => {
        try {
          const granted = await isNotificationPermissionGranted();
          if (!granted) {
            await requestNotificationPermission();
          }
        } catch {
          // ignore notification permission error
        }
      })();
    }
  }, [open]);

  const currentScope: ActiveScope = isDetached || !internalScope
    ? { type: 'global' }
    : internalScope;

  // A scope this shell may not own keeps its identity (the send path refuses it with a toast,
  // which is the honest answer), but it must never take a DURABLE action: bootstrap, `/clear`
  // and thread creation write on the coordinator's transcript or mint a scope row the backup
  // validator rejects. `team` is a valid ChatScopeType, so this is admission, not shape.
  const scopeAdmitted = isConversationScopeType(currentScope.type);

  const scopeKey = buildScopeKey(currentScope.type, currentScope.id);
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;

  const isCrScope = currentScope.type === 'cr' && Boolean(currentScope.id);

  // Phase 47 D-13: the active remote target is read from the SAME layout state the scope picker
  // and explorer use. It becomes the explicit `remoteTarget` on the real drawer turn. Kept as a
  // derived value (no new persisted state): a remote scope's id is the target-derived UUID.
  const activeRemoteConfigId = useLayoutStore((s) => s.activeRemoteConfigId);
  const activeRemoteRepoPath = useLayoutStore((s) => s.activeRemoteRepoPath);
  const activeRemoteBranch = useLayoutStore((s) => s.activeRemoteBranch);
  const isRemoteScope = currentScope.type === 'remote' && Boolean(activeRemoteConfigId);
  const currentRemoteTarget: RemoteToolTarget | undefined =
    isRemoteScope && activeRemoteConfigId
      ? {
          sshConfigId: activeRemoteConfigId,
          repoPath: activeRemoteRepoPath,
          branch: activeRemoteBranch,
        }
      : undefined;

  // Phase 47 D-08: when a remote target becomes active, register it so the drawer auto-activates
  // its scope via AIChatContext's `customScope ?? registeredTop ?? global` precedence. A manual
  // customScope still wins; we never call setCustomScope automatically and never persist it here.
  useEffect(() => {
    if (isStandaloneChat || !activeRemoteConfigId) return undefined;
    const targetUuid = deriveRemoteTargetUuid(
      activeRemoteConfigId,
      activeRemoteRepoPath,
      activeRemoteBranch
    );
    const title = `${activeRemoteConfigId} · ${activeRemoteRepoPath || '/'} · ${activeRemoteBranch || '-'}`;
    return registerActiveItem({ type: 'remote', id: targetUuid, title });
  }, [activeRemoteConfigId, activeRemoteRepoPath, activeRemoteBranch, registerActiveItem, isStandaloneChat]);

  // Per-tab runtime/request ownership. Runtime state stays ephemeral; durable history stays in Dexie.
  const tabRuntimes = useTabRuntimes();
  // Cleanup paths (unmount, scope change) must not re-run when the registry identity changes on publish.
  const tabRuntimesRef = useRef(tabRuntimes);
  tabRuntimesRef.current = tabRuntimes;
  // Tab that owns the in-flight turn; every transient write inside the send path targets it.
  const turnTabIdRef = useRef('');
  /** Every view alias this drawer mounted, so scope change / unmount releases exactly those. */
  const drawerViewIdsRef = useRef(new Set<string>());
  /** The tab whose runtime owns the on-screen card; set after the hydration fallback. */
  const activeRuntimeTabIdRef = useRef('');
  /**
   * Turn ids that are alive RIGHT NOW (MEDIUM-2). The checkpoint is written before the turn is
   * queued, so between that write and the runtime publishing `preparing` the tab would read
   * "Bị gián đoạn" and offer a dismiss button that erases the marker of the turn that is about to
   * run. In-memory on purpose: an app exit kills the process with the set, so a marker left on the
   * row after a restart is reported again — which is exactly what it means.
   */
  const liveTurnIdsRef = useRef(new Set<string>());

  // ---------------------------------------------------------------------------
  // Shared turn runtime (D-01). One conversation-keyed registry per db, acquired
  // through the shared seam so drawer and game adopt the same instance. A turn in
  // tab B never aborts tab A's request. No `useChatTurn` here: a hook keyed on the
  // active tab would release/abort on every tab switch and kill background turns.
  // ---------------------------------------------------------------------------
  // R3-MEDIUM-2: acquire is purely synchronous (a db swap retires the old registry on a
  // microtask), so it is safe to call inside render/useMemo.
  const registry = useMemo(() => acquireSharedRegistry(db), [db]);
  const configRef = useRef<{ endpoint: string; contextWindowTokens?: number } | null>(null);
  // Registry entries materialize deps once; a later mount must still reach the newest refs.
  const turnDepsRef = useRef<((tabId: string, threadId: string) => ChatTurnRuntimeDeps) | null>(null);
  // Live policy refs: the runtime enforces at start() so retry and programmatic starts see the
  // latest policy even though deps live for the registry entry's lifetime.
  const policyStateRef = useRef(policyState);
  policyStateRef.current = policyState;
  const devicePolicyRef = useRef(devicePolicy);
  devicePolicyRef.current = devicePolicy;
  // Host-side prelude (grounded routing, prompt assembly) is abortable per tab; the tool loop
  // itself is aborted by the runtime's own controller.
  const hostAbortRef = useRef(globalHostAbortMap);
  // Debug-log turn ids per tab, so the drawer's own debug console keeps tracking turns.
  const debugTurnRef = useRef(new Map<string, string>());
  const hostSignal = (tabId: string) => {
    let controller = hostAbortRef.current.get(tabId);
    if (!controller || controller.signal.aborted) {
      controller = createHostAbortController();
      hostAbortRef.current.set(tabId, controller);
    }
    return controller.signal;
  };
  const abortHostTurn = (tabId: string) => {
    hostAbortRef.current.get(tabId)?.abort();
    hostAbortRef.current.delete(tabId);
  };
  const cancelRunningToolsForTab = (tabId: string) => {
    const ids = globalRunningToolIds.get(tabId);
    if (!ids?.size) return;
    globalRunningToolIds.delete(tabId);
    for (const callId of ids) {
      void cancelToolCall(callId).catch(() => {});
    }
  };

  // Host-owned single call site: the runtime receives this loop as an injected dep.
  // Keeping the literal here is deliberate — `tests/phase25_1SafetyGates.test.ts` pins it.
  const runDrawerTurnLoop = useCallback<typeof runAiOrchestratorLoop>(
    (options) =>
      runAiOrchestratorLoop({
        ...options,
        ...(options.contextWindowTokens ?? configRef.current?.contextWindowTokens
          ? { contextWindowTokens: options.contextWindowTokens ?? configRef.current?.contextWindowTokens }
          : {}),
      }),
    []
  );

  const runDrawerTurnLoopRef = useRef(runDrawerTurnLoop);
  runDrawerTurnLoopRef.current = runDrawerTurnLoop;

  // Per-tab deps factory. Registry entries materialize deps once (the first turn on a
  // conversation key); every draw of the drawer republishes the latest closure so the
  // captured refs still reach this mount's state.
  const turnDepsFactory = (tabId: string, _threadId: string): ChatTurnRuntimeDeps => {
      const patch = (value: TabRuntimePatch) => tabRuntimesRef.current.patch(tabId, value);
      return {
        runLoop: (options) => runDrawerTurnLoopRef.current(options),
        saveMessage,
        describeMutation: describeToolMutationWithContext,
        db,
        enforceRequest: (request) => {
          const state = policyStateRef.current;
          const policy = devicePolicyRef.current;
          if (state === 'blocked' || (state === 'active' && !policy)) return null;
          if (state === 'active' && policy && policy.allowedModels.length) {
            const model = String(request.model ?? '').trim();
            return {
              ...request,
              model: isModelAllowed(policy, model) ? model : policy.allowedModels[0]!,
            };
          }
          return request;
        },
        onStatus: (status) => {
          patch({
            status: TURN_STATUS_TO_TAB[status],
            streamingStatus: stageLabelFor(status),
            ...(status === 'streaming' || status === 'tool' || status === 'synthesizing'
              ? { groundedLoadingStatus: null }
              : {}),
            ...(status === 'complete' || status === 'aborted' ? { streamingText: '' } : {}),
            ...(status === 'tool-limit' ? { streamingText: '', partialBuffer: '', toolProgress: null, groundedLoadingStatus: null } : {}),
          });
          setTurnRevision((prev) => prev + 1);

          if (ACTIVE_AI_STATUSES.includes(status)) {
            const currentTab = durableTabsRef.current.find((t) => t.id === tabId);
            const title = currentTab?.title ? `Chat: ${currentTab.title}` : 'AI Chat';
            aiTurnManager.registerTurn({
              id: tabId,
              scopeKey: scopeKeyRef.current,
              title,
              status,
              streamingStatusLabel: stageLabelFor(status),
              streamingText: tabRuntimesRef.current.get(tabId)?.streamingText ?? '',
              toolEvents: tabRuntimesRef.current.get(tabId)?.toolEvents ?? [],
              // The running tab is the turn's identity. Publish it so the footer indicator can
              // focus exactly this tab on click instead of guessing from the scope (which would
              // land on another tab of the same scope and look like a lost conversation).
              meta: { tabId },
              abort: () => {
                abortHostTurn(tabId);
                registry.abort(conversationKeyForTab(tabId), 'user-stop');
              },
            });
          } else {
            aiTurnManager.finishTurn(tabId, status);
          }
        },
        onDelta: (delta) => {
          const current = tabRuntimesRef.current.get(tabId)?.streamingText ?? '';
          const next = current + delta;
          patch({ streamingText: next, partialBuffer: next });
          const debugTurnId = debugTurnRef.current.get(tabId);
          if (debugTurnId) aiDebugService.appendStreamChunk(debugTurnId, delta);
          aiTurnManager.updateTurn(tabId, { streamingText: next });
        },
        onAbort: () => cancelRunningToolsForTab(tabId),
        onToolEvent: (event) => {
          // Real model call ids are the only key the registry accepts. `call` adds, `result`
          // removes; no timeout/watchdog is involved.
          const running = globalRunningToolIds.get(tabId) ?? new Set<string>();
          if (event.phase === 'call') {
            running.add(event.id);
            globalRunningToolIds.set(tabId, running);
          } else {
            running.delete(event.id);
            if (running.size) globalRunningToolIds.set(tabId, running);
            else globalRunningToolIds.delete(tabId);
          }
          const existing = tabRuntimesRef.current.get(tabId)?.toolProgress;
          // Bounded, id-keyed append: results replace their call row and the list is capped
          // globally, so N tool calls never grow the activity rail without limit.
          const nextEvents = capToolEvents(tabRuntimesRef.current.get(tabId)?.toolEvents ?? [], event);
          patch({
            toolProgress: existing === event.name ? null : event.name,
            toolEvents: nextEvents,
          });
          aiTurnManager.updateTurn(tabId, {
            toolEvents: nextEvents,
            toolProgress: existing === event.name ? null : event.name,
          });
          const debugTurnId = debugTurnRef.current.get(tabId);
          if (!debugTurnId) return;
          if (event.phase === 'call') {
            aiDebugService.recordToolCall(debugTurnId, {
              id: event.id,
              name: event.name,
              args: tryParseToolArgs(event.args),
            });
          } else {
            aiDebugService.recordToolResult(debugTurnId, event.id, event.result ?? '', event.durationMs);
          }
          // D-13: surface the canonical notice for a tool-driven server-empty
          // result, once per turn. Existing event handling above is unchanged.
          if (
            event.phase === 'result' &&
            !serverEmptySurfacedTabsRef.current.has(tabId) &&
            detectKnowledgeToolOutcome(event.name, event.result ?? '') === 'NO_PUBLISHED_SETS'
          ) {
            const noticeThreadId = tabRuntimesRef.current.get(tabId)?.threadId;
            if (!noticeThreadId) return;
            serverEmptySurfacedTabsRef.current.add(tabId);
            void saveMessage(
              {
                threadId: noticeThreadId,
                role: 'system',
                content: KNOWLEDGE_SERVER_EMPTY_NOTICE,
              },
              db
            ).catch(() => {
              // The notice is best-effort on the tool path; never break the turn.
            });
          }
        },
        onAwaitingApproval: ({ toolName, summary }) => {
          patch({ pendingConfirmation: { toolName, summary }, streamingStatus: 'Chờ xác nhận hành động...' });
          setTurnRevision((prev) => prev + 1);
          aiTurnManager.updateTurn(tabId, {
            status: 'awaiting-approval',
            streamingStatusLabel: 'Chờ xác nhận hành động...',
          });
        },
        onError: (info) => {
          patch({
            status: 'error',
            error: { code: info.code as TabRuntimeErrorCode, message: info.message, requestId: generateId() },
            streamingText: '',
            partialBuffer: '',
            groundedLoadingStatus: null,
          });
          setTurnRevision((prev) => prev + 1);
          aiTurnManager.finishTurn(tabId, 'error');
        },
      } satisfies ChatTurnRuntimeDeps;
  };
  turnDepsRef.current = turnDepsFactory;

  const [syncTrigger, setSyncTrigger] = useState(0);

  // Durable multi-tab state for all scopes from Dexie chatTabs table
  const durableTabs = useLiveQuery<ChatTab[]>(async () => {
    return listTabsByScope(scopeKey, db);
  }, [db, scopeKey, syncTrigger]) ?? [];
  const durableTabsRef = useRef<ChatTab[]>([]);
  durableTabsRef.current = durableTabs;

  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const activeTab = (selectedTabId ? durableTabs.find((t) => t.id === selectedTabId) : undefined)
    ?? durableTabs.find((t) => t.active)
    ?? durableTabs[0];
  const activeTabId = activeTab?.id ?? 'default';
  const activeTabThreadId = activeTab?.threadId;
  // Async hub handlers compare against the live tab id, not the one closed over at call time.
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;

  // Use durable tab ownership when available, but preserve legacy thread reads while tabs initialize.
  const thread = useLiveQuery<ChatThread | undefined>(() => {
    if (activeTabThreadId) return db.chatThreads.get(activeTabThreadId);
    return db.chatThreads.where('scopeKey').equals(scopeKey).first();
  }, [db, activeTabThreadId, scopeKey]);

  const activeThreadId = activeTabThreadId ?? thread?.id;

  useEffect(() => {
    return subscribeAIChatSync((payload) => {
      if (payload.type === 'message_saved') {
        if (!payload.threadId || payload.threadId === activeThreadId) {
          setSyncTrigger((prev) => prev + 1);
        }
      } else if (payload.type === 'tab_updated') {
        if (!payload.scopeKey || payload.scopeKey === scopeKey) {
          setSyncTrigger((prev) => prev + 1);
        }
      }
    });
  }, [activeThreadId, scopeKey]);

  // Draft typed before the durable tab resolved must not be dropped by the per-tab remount.
  const draftCarryRef = useRef<{ tabId: string; text: string }>({ tabId: '', text: '' });
  // Controlled composer needs a value even before the active tab's runtime is seeded.
  const [unseededDraft, setUnseededDraft] = useState('');

  // Seed a runtime for the active tab before any patch, so tab badges reflect real status (SC-2).
  useEffect(() => {
    if (!activeTabId || !activeThreadId) return;
    const registry = tabRuntimesRef.current;
    // Before the durable tab list resolves, the placeholder id owns the first turn's state.
    // Its runtime is kept until that turn ends (see activeRuntimeTabId), so nothing is re-keyed mid-flight.
    const runtime = registry.initialize(activeTabId, activeThreadId);
    const carry = draftCarryRef.current;
    if (carry.tabId !== activeTabId) {
      // Adopting the durable tab after the async tab/thread list resolves. On a fresh
      // "Open in chat" the pending draft is written while activeTabId is still the
      // provisional 'default', so it lives in unseededDraft (or the provisional runtime's
      // draft). Seed it into the real runtime now instead of dropping it (first-click loss).
      // ONLY draw from provisional state: carry.text from a different real tab must not bleed
      // into this one.
      const provisionalDraft = unseededDraft || (carry.tabId === 'default' ? carry.text : '');
      const handoffDraft = provisionalDraft || runtime.draft;
      if (handoffDraft !== runtime.draft) {
        registry.patch(activeTabId, { draft: handoffDraft });
      }
      draftCarryRef.current = { tabId: activeTabId, text: handoffDraft };
      // Handed off to the runtime; clear the provisional copy so a later tab switch
      // cannot re-seed an unrelated tab with this draft.
      if (unseededDraft) setUnseededDraft('');
    } else if (carry.text && !runtime.draft) {
      registry.patch(activeTabId, { draft: carry.text });
    }
  }, [activeTabId, activeThreadId, unseededDraft]);

  // Model & Token settings. Model is per-tab and durable in ChatTab.config.model (D-07).
  const [persistedDefaultModel, setPersistedDefaultModel] = useState<string>('');
  // Ref mirror so the resolver is never empty inside an async send that outruns the model effect.
  const persistedDefaultModelRef = useRef<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);

  // Runtime mirror first (patched synchronously), then durable config, then the persisted global default.
  const resolveActiveModel = () => {
    const current =
      tabRuntimes.get(activeTabId)?.model ||
      tabRuntimes.get(turnTabIdRef.current)?.model ||
      activeTab?.config?.model ||
      persistedDefaultModel ||
      persistedDefaultModelRef.current;
    if (policyState === 'active' && devicePolicy?.allowedModels.length) {
      return isModelAllowed(devicePolicy, current)
        ? current.trim()
        : devicePolicy.allowedModels[0]!;
    }
    return current;
  };

  const writeTabModel = useCallback(
    async (tab: ChatTab | undefined, model: string) => {
      if (!tab) return;
      try {
        await updateChatTab(tab.id, { config: { ...(tab.config ?? {}), model } }, db);
      } catch (err) {
        logAiChatError('Failed to update tab model', err);
        return;
      }
      tabRuntimesRef.current.patch(tab.id, { model });
    },
    [db]
  );

  const handleRefreshModels = useCallback(async () => {
    setIsRefreshingModels(true);
    try {
      const liveModels = await fetchAvailableModels(db);
      if (liveModels.length > 0) {
        setAvailableModels(liveModels);
        const active =
          policyState === 'active' && devicePolicy
            ? liveModels.filter((model) => isModelAllowed(devicePolicy, model))
            : liveModels;
        if (active.length === 0) {
          appMessage.warning('9router không có model nào nằm trong whitelist chính sách thiết bị.');
          return;
        }
        const current = resolveActiveModel();
        const next = active.includes(current) ? current : active[0];
        if (next) await writeTabModel(activeTab, next);
        appMessage.success(`Đã cập nhật ${liveModels.length} mô hình từ 9router`);
      } else {
        appMessage.warning('Không tìm thấy mô hình nào từ 9router');
      }
    } catch (err: any) {
      appMessage.error(`Không thể tải danh sách mô hình: ${err?.message || err}`);
    } finally {
      setIsRefreshingModels(false);
    }
  }, [activeTab, db, devicePolicy, policyState, writeTabModel]);

  const appliedDefaultModelKey = useRef<string | null>(null);
  useEffect(() => {
    if (policyState !== 'active' || !devicePolicy?.remoteSettings.defaultModel) return;
    const activeTabIdForPolicy = activeTab?.id;
    if (!activeTabIdForPolicy) return;
    const key = `${devicePolicy.issuedAt}:${devicePolicy.telegramUserId}:${activeTabIdForPolicy}`;
    if (appliedDefaultModelKey.current === key) return;
    const model = devicePolicy.remoteSettings.defaultModel;
    if (!isModelAllowed(devicePolicy, model)) return;
    appliedDefaultModelKey.current = key;
    const current = tabRuntimesRef.current.get(activeTabIdForPolicy)?.model || activeTab?.config?.model;
    if (current === model) return;
    void writeTabModel(activeTab, model);
  }, [devicePolicy, policyState, activeTab, writeTabModel]);

  useEffect(() => {
    let mounted = true;

    async function loadModels() {
      const cfg = await getNineRouterConfig(db);
      if (!mounted) return;
      persistedDefaultModelRef.current = cfg.defaultModel;
      setPersistedDefaultModel(cfg.defaultModel);

      // Seed a MISSING durable per-tab model once; never rewrite a model the user already chose.
      const durable = await listTabsByScope(scopeKey, db);
      if (!mounted) return;
      for (const tab of durable) {
        if (tab.type !== 'chat' || tab.config?.model) continue;
        try {
          // Conditional write inside one transaction: a model picked while this ran is never clobbered.
          const seeded = await db.transaction('rw', [db.chatTabs], async () => {
            const latest = await db.chatTabs.get(tab.id);
            if (!latest || latest.config?.model) return false;
            await db.chatTabs.update(tab.id, {
              config: { ...(latest.config ?? {}), model: cfg.defaultModel },
              updatedAt: new Date().toISOString(),
            });
            return true;
          });
          if (seeded) tabRuntimesRef.current.patch(tab.id, { model: cfg.defaultModel });
        } catch (err) {
          logAiChatError('Failed to seed tab model', err);
        }
      }

      const rec = await db.settings.get('ninerouter_cached_models');
      const cached = Array.isArray(rec?.value) ? (rec.value as string[]) : [];
      if (cached.length > 0) setAvailableModels(cached);

      if (open) {
        try {
          const liveModels = await fetchAvailableModels(db);
          if (mounted && liveModels.length > 0) setAvailableModels(liveModels);
        } catch {
          // ignore background fetch error
        }
      }
    }

    loadModels();
    return () => {
      mounted = false;
    };
  }, [db, open, scopeKey]);

  const handleModelChange = async (model: string) => {
    if (policyState === 'active' && devicePolicy && !isModelAllowed(devicePolicy, model)) {
      appMessage.error('Model nằm ngoài whitelist chính sách thiết bị.');
      return;
    }
    await writeTabModel(activeTab, model);
  };

  const messages = useLiveQuery<ChatMessage[]>(() => {
    if (!activeThreadId) return [];
    return getMessagesByThreadId(activeThreadId, db);
  }, [db, activeThreadId, syncTrigger]) ?? [];

  const ensureTurnTabRef = useRef<() => Promise<ChatTab>>(() =>
    Promise.reject(new Error('tab bootstrap not ready'))
  );

  useEffect(() => {
    // Non-CR and CR scopes adopt their legacy thread through getOrCreateActiveChatTab,
    // which is transactional and therefore safe against a concurrent send creating the same first tab.
    if (!scopeAdmitted) return; // never mint a tab over a coordinator-owned transcript
    if (durableTabs.length > 0) return;
    void ensureTurnTabRef.current().catch((err) =>
      logAiChatError('Failed to bootstrap first chat tab', err)
    );
  }, [currentScope.id, currentScope.type, db, durableTabs.length, scopeKey, scopeAdmitted]);

  // Ensure durable tabs are initialized in Dexie for the active scope
  const tabInitializationRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !scopeAdmitted || tabInitializationRef.current === scopeKey) return;
    tabInitializationRef.current = scopeKey;
    let cancelled = false;

    const initTabs = async () => {
      try {
        const existing = await listTabsByScope(scopeKey, db);
        if (cancelled) return;

        if (isCrScope && currentScope.id) {
          const ordinary = existing.filter((t) => t.type === 'chat');
          if (!existing.some((tab) => tab.active) && ordinary[0]) {
            await setActiveTab(scopeKey, ordinary[0].id, db);
          }
        }
      } catch (err) {
        tabInitializationRef.current = null;
        logAiChatError('Tab initialization error', err);
      }
    };

    void initTabs();
    return () => {
      cancelled = true;
    };
  }, [currentScope.id, currentScope.type, db, isCrScope, open, scopeKey]);

  const handleSelectTab = useCallback(
    async (tabId: string) => {
      setSelectedTabId(tabId);
      activeTabIdRef.current = tabId;
      try {
        await setActiveTab(scopeKey, tabId, db);
      } catch (err) {
        logAiChatError('Failed to set active tab', err);
      }
    },
    [db, scopeKey]
  );

  // A footer/progress-indicator click asks the drawer to focus one specific running tab. Apply
  // only once this scope's tabs are loaded; setActiveTab scopes the active-flag flip to this
  // scope, so other running sessions/tabs keep their state. One-shot: clear after applying.
  useEffect(() => {
    if (!focusRequest) return;
    const requestedKey = buildScopeKey(focusRequest.scope.type, focusRequest.scope.id);
    if (requestedKey !== scopeKey) return;
    const target = durableTabs.find((tab) => tab.id === focusRequest.tabId);
    // Tabs for this scope are loaded but the requested one is gone — never let a stale
    // request hijack a later tab selection in this scope.
    if (!target) {
      if (durableTabs.length > 0) clearFocusRequest();
      return;
    }
    if (activeTabId === focusRequest.tabId) {
      clearFocusRequest();
      return;
    }
    handleSelectTab(focusRequest.tabId).finally(clearFocusRequest);
  }, [focusRequest, scopeKey, durableTabs, activeTabId, handleSelectTab, clearFocusRequest]);

  const handleRenameTab = useCallback(
    async (tabId: string, title: string) => {
      try {
        await updateChatTab(tabId, { title }, db);
      } catch {
        appMessage.error('Không thể đổi tên tab');
      }
    },
    [db]
  );

  const handleAddTab = useCallback(async () => {
    // Same durable-write refusal as bootstrap and `/clear`: the "+" button is always present, and
    // in a coordinator-owned scope it would mint a tab over someone else's transcript.
    if (!scopeAdmitted) {
      appMessage.error('Phạm vi này do team coordinator sở hữu, không tạo tab chat được.');
      return;
    }
    try {
      const ordinaryCount = durableTabs.filter((t) => t.type === 'chat').length;
      const title = `💬 Cuộc trò chuyện #${ordinaryCount + 1}`;
      // Read fresh at creation time so a settings save without remount is picked up.
      const defaultModel = (await getNineRouterConfig(db)).defaultModel;
      const newTab = await createChatTab(
        {
          scopeType: currentScope.type,
          scopeKey,
          entityId: currentScope.id,
          title,
          ...(defaultModel ? { config: { model: defaultModel } } : {}),
        },
        db
      );
      await setActiveTab(scopeKey, newTab.id, db);
    } catch (err) {
      logAiChatError('Failed to add tab', err);
      appMessage.error('Không thể tạo tab mới');
    }
  }, [currentScope.id, currentScope.type, db, durableTabs, scopeKey]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const targetTab = durableTabs.find((t) => t.id === tabId);
      if (!targetTab) return;

      const isRunning =
        registry.peek(conversationKeyForTab(tabId))?.isRunning() ||
        tabRuntimes.get(tabId)?.status === 'processing';

      const doDelete = async () => {
        // A tab in a scope this shell may not own can only be a leftover from before admission
        // existed — deleting it also drops its messages and thread, i.e. the team's transcript.
        if (!scopeAdmitted) return;
        // Lifecycle rule: closing a tab drops ONLY its view state. The Rust task keeps
        // running; the user can stop it from the global activity panel by tool call id.
        tabRuntimes.discard(tabId);
        setTransientClarifyMessage(tabId, null);
        try {
          await deleteChatTab(tabId, db);
        } catch (err) {
          logAiChatError('Failed to delete tab', err);
          appMessage.error('Không thể đóng tab');
        }
      };

      if (isRunning) {
        modal.confirm({
          title: 'Xác nhận đóng tab',
          content: `Đóng tab “${targetTab.title}”? Tool đang chạy vẫn tiếp tục ở nền — mở lại tab hoặc dùng bảng Hoạt động để xem và hủy theo từng tác vụ.`,
          okText: 'Đóng tab',
          cancelText: 'Giữ lại',
          onOk: doDelete,
        });
      } else {
        void doDelete();
      }
    },
    [db, durableTabs, scopeAdmitted, setTransientClarifyMessage, tabRuntimes]
  );

  const handleReorderTabs = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= durableTabs.length ||
        toIndex >= durableTabs.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const reordered = [...durableTabs];
      const [moved] = reordered.splice(fromIndex, 1);
      if (!moved) return;
      reordered.splice(toIndex, 0, moved);

      try {
        await db.transaction('rw', [db.chatTabs], async () => {
          for (let i = 0; i < reordered.length; i++) {
            const item = reordered[i];
            if (item && item.order !== i) {
              await db.chatTabs.update(item.id, { order: i, updatedAt: new Date().toISOString() });
            }
          }
        });
      } catch (err) {
        logAiChatError('Failed to reorder tabs', err);
      }
    },
    [db, durableTabs]
  );

  // Evidence synthesis state (not part of a chat turn)
  const [synthesizingEvidenceId, setSynthesizingEvidenceId] = useState<string | null>(null);
  const [evidenceSynthesisError, setEvidenceSynthesisError] = useState<{
    id: string;
    message: string;
    requiresConfig: boolean;
  } | null>(null);
  const [scrollTrigger, setScrollTrigger] = useState(0);
  // Registry publishes are not React state; this bumps so the widget re-reads the runtime.
  const [turnRevision, setTurnRevision] = useState(0);

  const [externalInputValue, setExternalInputValue] = useState<string | null>(null);

  // Consume pendingDraft from AIChatContext into input draft without auto-sending
  useEffect(() => {
    if (open && pendingDraft) {
      setExternalInputValue(pendingDraft);
      clearPendingDraft();
    }
  }, [open, pendingDraft, clearPendingDraft]);

  // MCP toggle: isolated per-tab in activeTab.config.mcpEnabled (defaults to true)
  const currentTabMcpEnabled = activeTab?.config?.mcpEnabled !== false;

  const handleToggleMcpEnabled = useCallback(async (tabId?: string) => {
    const targetId = tabId || activeTabIdRef.current;
    if (!targetId || targetId === 'default') return;
    const tab = await db.chatTabs.get(targetId);
    if (!tab) return;
    const currentVal = tab.config?.mcpEnabled !== false;
    const nextVal = !currentVal;
    try {
      await updateChatTab(
        targetId,
        {
          config: { ...(tab.config || {}), mcpEnabled: nextVal },
        },
        db
      );
    } catch (err) {
      logAiChatError('Failed to update tab mcpEnabled', err);
    }
    appMessage.info(
      nextVal
        ? 'Đã bật công cụ MCP cho tab này.'
        : 'Đã tắt công cụ MCP cho tab này. AI chỉ sử dụng công cụ nội bộ.'
    );
  }, [db]);

  const tabStatuses = useMemo(() => {
    const statuses: Record<string, TabRuntimeStatus> = {};
    for (const t of durableTabs) {
      // LOW-6: badge follows the conversation runtime, not the per-view cache, so two
      // aliases of the same conversation can never disagree about its status.
      const rt = registry.peek(conversationKeyForTab(t.id));
      // Phase 3 §5.3: a checkpoint on the durable row is the only surviving evidence that a
      // turn was cut (app exit mid-turn). It is outranked ONLY by real turn state: a running or
      // failed runtime wins. `'idle'` does NOT: remounting seeds every tab runtime as idle, so
      // `?? 'idle'` would mask the checkpoint forever and the badge would never show. A healthy
      // tab has no checkpoint (every terminal path clears it), so idle+checkpoint can only mean
      // "cut last time".
      const turnStatus = rt
        ? TURN_STATUS_TO_TAB[rt.getStatus()]
        : tabRuntimes.get(t.id)?.status;
      // A marker written by a turn that is still going is not an interruption yet — it is a turn
      // in flight. `tabStatusFor` is where that rule lives (and is tested).
      const checkpointIsLive = t.checkpoint ? liveTurnIdsRef.current.has(t.checkpoint.requestId) : false;
      statuses[t.id] = tabStatusFor(turnStatus, t.checkpoint, checkpointIsLive);
    }
    return statuses;
  }, [durableTabs, tabRuntimes, registry, turnRevision]);

  const displayTabs: ChatTabItem[] = useMemo(() => {
    return durableTabs.map((t) => ({
      id: t.id,
      type: 'chat' as const,
      title: t.title,
      threadId: t.threadId,
      createdAt: t.createdAt,
      // The marker the user is looking at. Dismissing clears THIS one, not whatever took the
      // slot since the render (LOW-1).
      interruptedRequestId: t.checkpoint?.requestId,
    }));
  }, [durableTabs]);

  /**
   * P3-M3: the interrupted marker had no way out but "send another turn on this tab", which is
   * also a destructive ask (it starts an LLM call). Clearing the checkpoint is a pure row write;
   * `updateChatTab` already has a transaction, so no new repo function.
   *
   * LOW-1: clear only the marker this tab actually shows. A tab slot changes hand between turns,
   * so a blind `{ checkpoint: undefined }` — or re-reading the row at click time — could erase a
   * newer turn's marker that landed between the render and the click. The id must be the one the
   * button was RENDERED with, which is why it travels through `ChatTabItem`.
   */
  const handleDismissInterrupted = useCallback(
    (tabId: string, requestId: string | undefined) => {
      if (!requestId) return;
      void clearChatTabCheckpointIfOwned(tabId, requestId, db)
        .then(() => setTurnRevision((prev) => prev + 1))
        .catch((error) => logAiChatError('Dismiss interrupted marker failed', error));
    },
    [db]
  );

  const handleConfirmAction = useCallback((confirmed: boolean) => {
    const ownerTabId = activeRuntimeTabIdRef.current;
    tabRuntimesRef.current.patch(ownerTabId, {
      pendingConfirmation: null,
    });
    registry.peek(conversationKeyForTab(ownerTabId))?.resolveApproval(confirmed);
    setTurnRevision((prev) => prev + 1);
  }, [registry]);

  // Every render and every callback reads one owner: the active tab's runtime. Only while the
  // durable tab list is hydrating does the in-flight turn's runtime stand in, because the
  // placeholder id owns that turn.
  const activeRuntimeIsProvisional = !durableTabs.some((tab) => tab.id === activeTabId);
  const activeRuntimeTabId = activeRuntimeIsProvisional
    ? turnTabIdRef.current || activeTabId
    : activeTabId;
  activeRuntimeTabIdRef.current = activeRuntimeTabId;
  const activeRuntime = tabRuntimes.get(activeRuntimeTabId);
  const runtimeTabId = activeRuntimeTabId;
  // Live UI signal of the active conversation: status/phase/queue/approval only (C-M1 —
  // subscribing to full view state would re-render this ~2700-line drawer on every token).
  const activeKey = conversationKeyForTab(activeRuntimeTabId);
  const activeUiSignal = useSyncExternalStore(
    useCallback(
      (cb) => registry.subscribeUiSignal(activeKey, activeRuntimeTabId, cb),
      [registry, activeKey, activeRuntimeTabId]
    ),
    () => registry.getUiSignal(activeKey) ?? EMPTY_UI_SIGNAL,
    () => EMPTY_UI_SIGNAL
  );
  const activeTurnRuntime = registry.peek(activeKey);
  const activeToolEvents = activeRuntime?.toolEvents ?? [];
  const activeRoutedScope = routedScopeByTab[activeRuntimeTabId] ?? null;

  // Background turns continue running when the drawer unmounts, view switches or a tab
  // is closed. Only the explicit Stop action (or app exit) may end a Rust tool task.
  useEffect(() => {
    return () => {
      // Intentionally do NOT abort tab runtimes on unmount.
    };
  }, []);

  // On scope change: release every view alias of this drawer. The conversations keep
  // running; only the aliases are dropped.
  useEffect(() => {
    return () => {
      for (const tabId of [...drawerViewIdsRef.current]) {
        registry.releaseView(conversationKeyForTab(tabId), tabId);
      }
      drawerViewIdsRef.current.clear();
    };
  }, [registry, currentScope.type, currentScope.id]);

  const handleStopGeneration = () => {
    // Explicit Stop is the ONLY user path that ends tool tasks: cancel by real call id via
    // the registry, then abort the conversation (active prepare turn + queued turns).
    cancelRunningToolsForTab(activeRuntimeTabId);
    abortHostTurn(activeRuntimeTabId);
    registry.abort(conversationKeyForTab(activeRuntimeTabId), 'user-stop');
    aiTurnManager.abortTurn(activeRuntimeTabId);
    const runtime = tabRuntimesRef.current.get(activeRuntimeTabId);
    runtime?.requestController?.abort();
    tabRuntimesRef.current.patch(activeRuntimeTabId, {
      pendingConfirmation: null,
      requestController: undefined,
    });
    setTurnRevision((prev) => prev + 1);
  };

  // Single-flight only while a creation is in flight: the bootstrap effect and a send path must not
  // each create a first tab, but a resolved result must never be cached across tab switches.
  const ensureTabPromiseRef = useRef<{ scopeKey: string; promise: Promise<ChatTab> } | null>(null);
  const ensureTurnTab = () => {
    const inFlight = ensureTabPromiseRef.current;
    if (inFlight && inFlight.scopeKey === scopeKey) return inFlight.promise;
    // Await the fresh config before insert so bootstrap cannot beat first-boot settings load.
    const promise = getNineRouterConfig(db).then((cfg) =>
      getOrCreateActiveChatTab(
        {
          scopeType: currentScope.type,
          scopeKey,
          entityId: currentScope.id,
          title: currentScope.title,
          ...(cfg.defaultModel ? { config: { model: cfg.defaultModel } } : {}),
        },
        db
      )
    ).finally(() => {
      if (ensureTabPromiseRef.current?.promise === promise) ensureTabPromiseRef.current = null;
    });
    ensureTabPromiseRef.current = { scopeKey, promise };
    return promise;
  };
  ensureTurnTabRef.current = ensureTurnTab;

  const notifyIfBlurred = (content: string) => {
    const isBlurred = typeof document !== 'undefined' && (document.hidden || !document.hasFocus?.());
    if (!isBlurred) return;
    const snippet = content.trim().slice(0, 120);
    void sendDesktopNotification({
      title: `${APP_NAME} AI`,
      body: snippet + (content.trim().length > 120 ? '...' : ''),
      tag: 'ai-turn-finished',
      deeplink: isStandaloneChat ? NotificationDeepLink.aiPopout : NotificationDeepLink.dashboard,
    });
  };

  const patchTurnError = (
    code: 'request_failed' | 'invalid_response' | 'timeout',
    message: string,
    ownerTabId = turnTabIdRef.current
  ) => {
    tabRuntimes.patch(ownerTabId, {
      status: 'error',
      error: { code, message, requestId: generateId() },
      groundedLoadingStatus: null,
      streamingStatus: null,
    });
    setTurnRevision((prev) => prev + 1);
  };

  /**
   * One Drawer turn. Prompt composition, grounding, clarify routing and host
   * callbacks stay here; the turn state machine itself lives in the shared runtime.
   * The prelude runs INSIDE the registry slot (as the `prepare` step), so `phase`
   * already paints preparing/queued without host-side token bookkeeping.
   */
  // D-13: at most one canonical server-empty notice row per tab turn, including
  // the shared-widget tool-event path (Analysis Mode).
  const serverEmptySurfacedTabsRef = useRef(new Set<string>());

  /** Close the debug console row for this tab on any terminal path, Stop included. */
  const finishDebugTurn = (tabId: string, phase: string, content?: string) => {
    const debugTurnId = debugTurnRef.current.get(tabId);
    if (!debugTurnId) return;
    debugTurnRef.current.delete(tabId);
    if (phase === 'aborted' || phase === 'cancelled') {
      aiDebugService.finishTurn(debugTurnId, { aborted: true });
    } else if (phase === 'error') {
      aiDebugService.finishTurn(debugTurnId, { error: 'request_failed' });
    } else if (phase === 'tool-limit') {
      aiDebugService.finishTurn(debugTurnId, { error: 'tool_limit' });
    } else {
      aiDebugService.finishTurn(debugTurnId, { finalResponse: content ?? '' });
    }
  };

  /**
   * The single submit path. Only three entrances put a turn in the registry queue (DESIGN §C):
   * approval-park (a send while a card waits), retry, and game chat. The composer itself is
   * DISABLED while a turn streams (`ChatInputBar`), so "type more mid-stream" is a queue path
   * only through the handler — that guard is deliberate, not a bug; keep it.
   *
   * Returns whether the text was ADMITTED. `false` makes the composer keep the draft, so a
   * refusal (policy blocked, coordinator-owned scope, no thread yet) never eats the message.
   */
  const handleSendTurn = async (
    text: string,
    overrideScope?: ActiveScope,
    options: { retryUserMessageId?: string | null } = {}
  ): Promise<boolean> => {
    const trimmed = text.trim();
    if (!trimmed) return false;

    if (policyState === 'blocked') {
      appMessage.error('Chưa có quyền dùng Chat. Liên hệ admin để được cấp quyền.');
      return false;
    }

    // A yes/no answer belongs to a tab THIS drawer owns — never to another surface
    // (the game modal parks its own card on the same shared registry). Prefer the visible
    // tab, then any other drawer tab, and never resolve a key the drawer has no alias for.
    // R2-M2: ownership comes from the durable tabs, not just from tabs that sent in this
    // mount — after a remount the send-populated set is empty and a parked card would be
    // unreachable even though its tab is right here.
    const drawerKeys = new Set<string>([
      ...durableTabsRef.current.map((tab) => conversationKeyForTab(tab.id)),
      ...[...drawerViewIdsRef.current].map((tabId) => conversationKeyForTab(tabId)),
    ]);
    const awaitingKey = (key: string) =>
      registry.peek(key)?.getStatus() === 'awaiting-approval';
    const visibleKey = conversationKeyForTab(activeTabIdRef.current || activeTabId);
    const candidateKeys = drawerKeys.has(visibleKey) ? [visibleKey, ...drawerKeys] : drawerKeys;
    const approvalOwnerKey = [...candidateKeys].find(awaitingKey);
    const approvalOwner: [string, ChatTurnRuntime] | undefined = approvalOwnerKey
      ? [approvalOwnerKey, registry.peek(approvalOwnerKey)!]
      : undefined;
    if (approvalOwner) {
      const lower = trimmed.toLowerCase();
      const approve = /^(yes|y|có|co|ok|được|duoc|đồng ý|dong y|xác nhận|xac nhan)$/i.test(lower);
      const reject = /^(no|n|không|khong|cancel|hủy|huy|từ chối|tu choi)$/i.test(lower);
      if (approve || reject) {
        const [ownerKey, ownerRuntime] = approvalOwner;
        ownerRuntime.resolveApproval(approve);
        // Patch every view alias of the owner so no other tab keeps a ghost card.
        for (const viewId of registry.viewsOf(ownerKey)) {
          if (tabRuntimesRef.current.get(viewId)) {
            tabRuntimesRef.current.patch(viewId, {
              pendingConfirmation: null,
                    });
          }
        }
        setTurnRevision((prev) => prev + 1);
        return true;
      }
    }

    if (trimmed === '/clear') {
      await handleClearContext();
      return true;
    }

    const effectiveScope = overrideScope ?? currentScope;
    // A team transcript belongs to `teamRunCoordinator`, never to this drawer's registry. The
    // scope can arrive from two unvalidated sources (popout hash, persisted localStorage), so
    // the refusal lives here at the send path: no queue entry, no half-started turn — just a
    // toast. See `turnOwner.ts`.
    try {
      assertConversationScope(effectiveScope.type);
    } catch (error) {
      if ((error as { code?: string }).code === TURN_OWNER_MISMATCH) {
        appMessage.error('Phạm vi này do team coordinator sở hữu, không gửi từ khung chat được.');
        return false;
      }
      throw error;
    }
    // The tab the user is looking at owns the turn. Reading the live ref avoids a send landing on
    // the previous tab while its durable active pointer is still being written.
    const visibleTab =
      durableTabs.find((tab) => tab.id === activeTabIdRef.current) ??
      durableTabs.find((tab) => tab.id === activeTabId);
    const turnTab = visibleTab ?? (await ensureTurnTab());
    const turnTabId = turnTab.id;
    turnTabIdRef.current = turnTabId;
    serverEmptySurfacedTabsRef.current.delete(turnTabId);
    drawerViewIdsRef.current.add(turnTabId);

    const threadId = turnTab.threadId ?? activeThreadId;
    if (!threadId) return false;

    const turnKey = conversationKeyForTab(turnTabId);
    // Sends are QUEUED, never dropped (LOW-9): a busy conversation runs this turn once the
    // active one settles. `entry.activePending` + the queue are the only send bookkeeping.

    // Clarification continuation (D-06): only the owning tab's pending clarify counts.
    const clarifyState = clarifyByTab[turnTabId];
    let nextClarifyTurnCount = 1;
    if (clarifyState) {
      nextClarifyTurnCount = clarifyState.turnCount + 1;
      if (nextClarifyTurnCount > 2) {
        setTransientClarifyMessage(turnTabId, null);
        patchTurnError(
          'request_failed',
          'Chưa thể xác định rõ ý định sau 2 lần hỏi. Vui lòng đặt câu hỏi cụ thể hơn hoặc chọn tác vụ cụ thể trong giao diện.',
          turnTabId
        );
        return false;
      }
    }

    // Slash command aliases stay a Drawer affordance; standalone sends the literal command.
    let effectivePrompt = trimmed;
    if (!isStandaloneChat) {
      if (trimmed.startsWith('/plan')) {
        const extra = trimmed.replace(/^\/plan\s*/, '').trim();
        effectivePrompt = extra ? `Lập kế hoạch: ${extra}` : 'Lập kế hoạch công việc hôm nay';
      } else if (trimmed.startsWith('/status')) {
        const extra = trimmed.replace(/^\/status\s*/, '').trim();
        effectivePrompt = extra ? `Báo cáo tiến độ: ${extra}` : 'Báo cáo tiến độ hiện tại';
      } else if (trimmed.startsWith('/overdue')) {
        const extra = trimmed.replace(/^\/overdue\s*/, '').trim();
        effectivePrompt = extra ? `Kiểm tra tác vụ quá hạn: ${extra}` : 'Kiểm tra các tác vụ quá hạn';
      } else if (trimmed.startsWith('/help')) {
        const extra = trimmed.replace(/^\/help\s*/, '').trim();
        effectivePrompt = extra ? `Hướng dẫn: ${extra}` : 'Hướng dẫn sử dụng trợ lý AI và các lệnh';
      }
    }

    const promptText = effectivePrompt === trimmed ? trimmed : effectivePrompt;
    // D-08: standalone never resolves TaskMate entity mentions; file references stay separate.
    const mentioned = isStandaloneChat ? null : extractMentionedEntityIds(trimmed);
    // 261126-rfx: the attached set is the turn's tool identity. Resolve it BEFORE the user
    // row is persisted so chip and tool scope share one immutable snapshot.
    const turnReferences = tabRuntimesRef.current.get(turnTabId)?.references ?? [];
    const allFiles = Array.from(new Set([...turnReferences, ...(mentioned?.filePaths ?? [])]));
    if (allFiles.length !== turnReferences.length) {
      tabRuntimesRef.current.patch(turnTabId, { references: allFiles });
    }
    const attachedPaths = allFiles.length > 0 ? allFiles : undefined;
    const referencedFilesBlock = buildReferencedFilesPrompt(allFiles);

    // ---- EAGER: only fields that belong to THIS turn. Never reset streaming text, tool events,
    // status or a parked approval card here — a previous turn may still stream or be parked.
    tabRuntimesRef.current.initialize(turnTabId, threadId);
    tabRuntimesRef.current.patch(turnTabId, {
      error: null,
      lastSubmittedText: trimmed,
      retryUserMessageId: null,
    });
    setScrollTrigger((prev) => prev + 1);

    // A2c: start the user-row write now (not awaited) so the transcript updates immediately and
    // submit order equals click order. The preparer awaits it only for the retry identity.
    const userRowPromise: Promise<{ id: string }> = (async () => {
      const existingRow = options.retryUserMessageId
        ? await db.chatMessages.get(options.retryUserMessageId)
        : undefined;
      if (
        existingRow &&
        existingRow.role === 'user' &&
        existingRow.threadId === threadId &&
        existingRow.content === promptText
      ) {
        return existingRow;
      }
      return saveMessage(
        {
          threadId,
          role: 'user',
          content: promptText,
          ...(attachedPaths ? { attachments: attachedPaths } : {}),
        },
        db
      );
    })();
    // A turn stopped before it takes the slot rejects this promise with nobody awaiting it.
    void userRowPromise.catch(() => {});

    const clientTurnId = crypto.randomUUID();
    // Admission = "the preparer accepted it", NOT "submit() was called". A preparer that refuses
    // (no key) means no turn exists, so the composer must keep the text. Resolves on the FIRST
    // of: prelude succeeded (true) / RefusedSendError (false). Waiting for the whole turn would
    // hold the draft hostage for its full duration; resolving early keeps today's feel and adds
    // no second read of the API key.
    // Ceiling: if every settle point were removed, the composer would keep the draft forever
    // (a stale draft, not a frozen UI). Acceptable degradation, and the four settle points make
    // it unreachable; do not add a timeout to compensate.
    let resolveAdmission: (admitted: boolean) => void = () => {};
    const admission = new Promise<boolean>((resolve) => {
      resolveAdmission = resolve;
    });

    // ---- PREPARER: the shared adapter owns the whole P1–P7 prelude inside the slot. The shell
    // keeps only what the registry cannot see: the eager user row, per-tab UI patches, the
    // device-policy hook and the debug row. `buildTurn` validates synchronously, so a cancelled
    // turn throws before any DB read.
    let charLimit: number | undefined;
    const adapterTurn = await buildTurn({
      db,
      threadId,
      scopeKey,
      text: promptText,
      clientTurnId,
      signal: hostSignal(turnTabId),
      ...(options.retryUserMessageId
        ? { retryUserMessageId: options.retryUserMessageId }
        : {}),
      resolveRetryUserMessageId: async () => (await userRowPromise).id,
      hostViewId: turnTabId,
      hostContext: {
        shell: 'drawer',
        scope: effectiveScope,
        clock: {
          todayStr: getTodayDateString(),
          weekday: dayjs().format('dddd'),
          time: dayjs().format('HH:mm'),
        },
        referencedFilesBlock,
        resolveSystemInstruction: async (config) => {
          charLimit = config.charLimit;
          return resolveTurnSystemInstruction(
            effectiveScope,
            db,
            config.charLimit,
            allFiles,
            currentRemoteTarget ?? null
          );
        },
        // Rev 8b: each resolver degrades instead of throwing. This shell owns the catch+log so a
        // failed advisory fragment never fails the turn (HEAD parity), and a failure is visible.
        resolveConventions: async () => {
          try {
            return await resolveTurnConventions(effectiveScope, db);
          } catch (err) {
            logAiChatError('Conventions resolution error', err);
            return '';
          }
        },
        resolveGraphitiSkillSegment: async (text) => {
          try {
            return await getGraphitiSkillSegment(db, text);
          } catch (err) {
            logAiChatError('Graphiti skill segment resolution error', err);
            return '';
          }
        },
        resolveMentionedContexts: async () => {
          try {
            return await resolveTurnMentionedContexts(mentioned, effectiveScope, db, charLimit);
          } catch (err) {
            logAiChatError('Mentioned context resolution error', err);
            return [];
          }
        },
        isStandaloneChat,
        isCrScope,
        currentRemoteTarget: currentRemoteTarget ?? null,
        attachedPaths: attachedPaths ?? null,
        tabConfigMcpEnabled: turnTab.config?.mcpEnabled !== false,
      },
      ui: {
        resolveModel: resolveActiveModel,
        onConfigResolved: (config) => {
          configRef.current = {
            endpoint: config.endpoint,
            ...(config.contextWindowTokens
              ? { contextWindowTokens: config.contextWindowTokens }
              : {}),
          };
          if (config.defaultModel) persistedDefaultModelRef.current = config.defaultModel;
        },
        onTurnStarted: (info) => {
          debugTurnRef.current.set(
            turnTabId,
            aiDebugService.startTurn({
              scope: info.scope,
              model: info.model,
              systemPrompt: info.systemPrompt,
              messagesSent: [
                { role: 'system', content: info.systemPrompt },
                ...(info.history as Array<{ role: 'user' | 'assistant'; content: string }>),
                { role: 'user', content: info.userText },
              ],
              toolsSent: info.tools as AiToolDefinition[],
            })
          );
        },
        onSourceToolsMissing: () => {
          appMessage.warning('Không discovery được source tool từ svng-source; hãy kiểm tra máy chủ.');
        },
        createDeps: (viewId, depsThreadId) => turnDepsRef.current!(viewId, depsThreadId),
      },
    });

    const prepareTurn = async (slot: TurnSlot): Promise<ChatTurnRequest> => {
      // Eager reset, exactly like HEAD's first prelude statement: the slot is open, so the tab
      // must already read "preparing" (Stop becomes reachable) while heavy steps still run.
      tabRuntimesRef.current.patch(turnTabId, {
        streamingText: '',
        toolEvents: [],
        streamingStatus: 'preparing',
        groundedLoadingStatus: 'preparing',
        pendingConfirmation: null,
      });
      let request: ChatTurnRequest;
      try {
        request = await adapterTurn.prepare(slot);
      } catch (err) {
        if (err instanceof MissingApiKeyError) {
          // HEAD shows a specific "open AI Settings" card and refuses without a failure toast.
          patchTurnError(
            'request_failed',
            'Chưa cấu hình API Key 9router. Vui lòng mở Cài đặt AI để thiết lập.',
            turnTabId
          );
          resolveAdmission(false);
          throw new RefusedSendError();
        }
        throw err;
      }
      // The eager row is this turn's user identity; the engine reuses it (persistUserMessage
      // false) so a retry never writes a second copy.
      const userMessageId = (await userRowPromise).id;
      tabRuntimesRef.current.patch(turnTabId, { retryUserMessageId: userMessageId });
      resolveAdmission(true);
      return request;
    };

    // Phase 3 §5.3: mark the tab BEFORE the turn is queued. An app exit between here and the
    // outcome would otherwise leave no trace at all — runtime gone, user row persisted, no
    // assistant row — and the transcript would read as "the model never answered". Written
    // before `registry.submit` on purpose: writing it in `.then` leaves the window uncovered.
    // A checkpoint write failure must never cost the user their message, so it is logged only.
    // It can only REPORT an interruption — there is no half transcript to resume from.
    const markCheckpoint = (next: ChatTabCheckpoint | undefined) =>
      updateChatTab(turnTabId, { checkpoint: next }, db).catch((error) =>
        logAiChatError('Checkpoint write failed', error)
      );
    /** Clear the checkpoint only if it is still THIS turn's (a tab slot is shared by turns). */
    const clearOwnCheckpoint = () =>
      clearChatTabCheckpointIfOwned(turnTabId, clientTurnId, db).catch((error) =>
        logAiChatError('Checkpoint clear failed', error)
      );
    // Registered BEFORE the write, not after: the row commit wakes the live query, and a render
    // that lands between `await` resolving and an `add()` on the next line would see a checkpoint
    // no one owns — the exact flicker this set exists to prevent. `markCheckpoint` never rejects
    // (its own `.catch` logs), so a failure still reaches `registry.submit` and cleans up there.
    liveTurnIdsRef.current.add(clientTurnId);
    await markCheckpoint({
      requestId: clientTurnId,
      step: 'streaming',
      startedAt: new Date().toISOString(),
      status: 'interrupted',
    });

    // `registry.submit` can THROW synchronously: `materialize` rejects a turn it cannot build deps
    // for. Nothing has run, so no terminal callback will fire — the checkpoint written above would
    // outlive the attempt and the tab would read "Bị gián đoạn" forever for a turn that never
    // started. Clear our own marker here, settle admission (the preparer never ran), and rethrow.
    let turnDone: Promise<Outcome>;
    try {
      turnDone = registry.submit(turnKey, prepareTurn, {
        // The entry already materialized these deps on its first turn; the adapter's copy is
        // identical, so passing it back keeps the registry's one-deps-per-entry invariant.
        createDeps: () => adapterTurn.deps,
        viewId: turnTabId,
        clientTurnId,
      });
    } catch (error) {
      liveTurnIdsRef.current.delete(clientTurnId);
      resolveAdmission(false);
      finishDebugTurn(turnTabId, 'aborted');
      void clearOwnCheckpoint();
      throw error;
    }
    // Terminal paths clear the checkpoint — UNLESS this is the interruption the marker exists to
    // report. An app exit kills the turn, so its rejection is the one case where the marker must
    // survive to the next mount. A user Stop is not an interruption and does clear it.
    void turnDone
      .then((outcome) => {
        // The turn is over: whatever happens to the marker below, no live turn owns it any more.
        liveTurnIdsRef.current.delete(clientTurnId);
        // Defensive: the preparer already settled this on success. Settling again is a no-op.
        resolveAdmission(true);
        finishDebugTurn(turnTabId, outcome.phase, outcome.content);
        if (outcome.phase === 'complete' && outcome.content) {
          notifyIfBlurred(outcome.content);
          tabRuntimesRef.current.patch(turnTabId, { retryUserMessageId: null });
        }
        setTurnRevision((prev) => prev + 1);
        // An abort RESOLVES `{ phase: 'aborted' }` — it does not throw — so the common case
        // (app exit while the turn is streaming) lands HERE, not in `.catch`. Keep the marker
        // for an app exit; a user Stop is not an interruption and does clear it.
        if (outcome.phase === 'aborted' && outcome.reason === 'app-exit') return;
        void clearOwnCheckpoint();
      })
      .catch((err) => {
        // Same as `.then`: nothing is running any more, so the marker is no longer "in flight".
        liveTurnIdsRef.current.delete(clientTurnId);
        // Anything that ends the turn before the preparer ran (aborted while queued, unknown
        // failure) must still settle admission, or the composer would hold the draft forever.
        resolveAdmission(false);
        finishDebugTurn(turnTabId, 'aborted');
        // App exit: KEEP the marker. This is precisely the state the next mount must report as
        // "Bị gián đoạn" — clearing it here made step 3 dead code for its own main case.
        if (isTurnAbortedError(err) && err.reason === 'app-exit') return;
        void clearOwnCheckpoint();
        // A refusal inside the preparer (no key) already answered `false` through admission, so
        // the composer never cleared and the text is still there. Patching the draft here would
        // be a no-op anyway (`value` still holds the old string, so the effect never fires).
        if (err instanceof RefusedSendError) return;
        // Stop-queued turns must not paint a failure card.
        if (isTurnAbortedError(err)) return;
        logAiChatError('Send message error', err);
        patchTurnError('request_failed', 'Không thể hoàn tất phản hồi AI. Vui lòng thử lại.', turnTabId);
      });
    return admission;
  };

  // Async host callbacks compare against the live handler, not the one closed over at render time.
  const handleSendTurnRef = useRef(handleSendTurn);
  handleSendTurnRef.current = handleSendTurn;

  const handleEvidenceOnlySynthesize = async (prevGrounding: ChatMessageGrounding) => {
    const activeThread = thread;
    if (!activeThread || synthesizingEvidenceId) return;

    const evidenceId = prevGrounding.createdAt;
    setEvidenceSynthesisError(null);

    const apiKey = await getNineRouterApiKey(db);
    const config = await getNineRouterConfig(db);
    const model = resolveActiveModel();
    if (!apiKey || !config.endpoint || !model) {
      setEvidenceSynthesisError({
        id: evidenceId,
        message: 'Chưa cấu hình đầy đủ API Key, endpoint hoặc mô hình 9router.',
        requiresConfig: true,
      });
      return;
    }

    setSynthesizingEvidenceId(evidenceId);
    try {
      const deps = createDefaultGroundedTurnDeps({
        knowledgeBaseUrl: knowledgeConfig.baseUrl,
        knowledgeToken: knowledgeConfig.token,
        db,
      });

      const allMsgs = await getMessagesByThreadId(activeThread.id, db);
      const msgIndex = allMsgs.findIndex(
        (m) => m.grounding && m.grounding.createdAt === evidenceId
      );
      let originalQuery = '';
      if (msgIndex > 0) {
        for (let i = msgIndex - 1; i >= 0; i--) {
          const candidateMsg = allMsgs[i];
          if (candidateMsg && candidateMsg.role === 'user' && candidateMsg.content) {
            originalQuery = candidateMsg.content;
            break;
          }
        }
      }

      const res = await synthesizeFromStoredEvidence(prevGrounding, deps, {
        query: originalQuery,
        endpoint: config.endpoint,
        apiKey,
        model,
        promptVersion: 'grounded-v1',
      });

      if (res.kind !== 'grounded_answer') {
        throw new Error('Mô hình không tạo được câu trả lời từ bằng chứng đã lưu.');
      }

      const target = allMsgs.find(
        (m) => m.grounding && m.grounding.createdAt === evidenceId
      );
      if (!target) {
        throw new Error('Không tìm thấy kết quả bằng chứng cần tổng hợp.');
      }
      // Goes through the repo so the DLP gate masks this grounding too (it is the same kind of
      // text as a fresh message's, and legacy rows restored from old backups still hit this path).
      await updateChatMessageGrounding(target.id, res.grounding, db);
    } catch (err: any) {
      setEvidenceSynthesisError({
        id: evidenceId,
        message: err?.message || 'Không thể tạo câu trả lời từ bằng chứng.',
        requiresConfig: false,
      });
    } finally {
      setSynthesizingEvidenceId(null);
    }
  };

  // Explicit broader-retrieval action: one fixed new turn, original message immutable (D-04).
  const findingRelatedRef = useRef<string | null>(null);
  const [findingRelatedKey, setFindingRelatedKey] = useState<string | null>(null);

  const handleFindRelated = async (
    entity: PersistedEntityRef,
    sourceMessageId: string
  ) => {
    const key = `${sourceMessageId}:${entity.urn}`;
    if (findingRelatedRef.current) return;
    findingRelatedRef.current = key;
    setFindingRelatedKey(key);
    try {
      await handleSendTurn(`Tìm mọi quan hệ liên quan đến ${entity.canonicalName}`);
    } finally {
      findingRelatedRef.current = null;
      setFindingRelatedKey(null);
    }
  };

  // Phase 47 D-12 (Pitfall 7, T-47-10): a remote `path:line` citation opens the readonly remote
  // file tab at that line via the one-shot initialLine param. The chip carries ONLY a repo-relative
  // path + line; the SSH config/repo/branch come from the ACTIVE remote target, never from the
  // model-produced citation text, so a click cannot navigate to another host. Document citations
  // keep their existing setActivePreviewCitation path untouched.
  const handleRemoteCitationActivate = useCallback(
    async (citation: RemoteCitationRef) => {
      const configId = useLayoutStore.getState().activeRemoteConfigId;
      if (!configId) return;
      const repoPath = useLayoutStore.getState().activeRemoteRepoPath;
      const branch = useLayoutStore.getState().activeRemoteBranch;
      const config = await getSshConfigById(configId, db);
      if (!config) return;
      useLayoutStore.getState().openTab({
        id: `remote:${citation.relativePath}`,
        title: citation.relativePath.split('/').pop() || citation.relativePath,
        viewType: 'remote_file',
        closable: true,
        params: {
          config,
          repoPath,
          branch,
          filePath: citation.relativePath,
          initialLine: citation.line,
        },
      });
    },
    [db]
  );

  const groundedCallbacks: GroundedAnswerCardCallbacks = {
    onFindRelated: (entity, sourceMessageId) => {
      void handleFindRelated(entity, sourceMessageId);
    },
    findingRelatedKey,
    onCitationActivate: (c) => setActivePreviewCitation(c),
    onCandidateSelect: (urn) => {
      void handleSendTurn(urn, undefined, {
        retryUserMessageId: tabRuntimesRef.current.get(runtimeTabId)?.retryUserMessageId ?? null,
      });
    },
    onRefinementSelect: (label) => {
      // Populates input without auto-send (UI-SPEC Interaction Contracts)
      setExternalInputValue(label);
    },
    onEvidenceOnlySynthesize: () => {
      const lastGrounded = [...messages].reverse().find((m) => m.grounding)?.grounding;
      if (lastGrounded) {
        void handleEvidenceOnlySynthesize(lastGrounded);
      }
    },
    onInvalidRetry: () => {
      const runtime = tabRuntimesRef.current.get(runtimeTabId);
      const lastSubmittedText = runtime?.lastSubmittedText;
      if (lastSubmittedText) {
        void handleSendTurn(lastSubmittedText, undefined, {
          retryUserMessageId: runtime?.retryUserMessageId ?? null,
        });
      }
    },
    onAuthRepair: () => {
      onOpenSettings?.();
    },
    onConfigRepair: () => {
      onOpenSettings?.();
    },
    onFreshLookup: () => {
      const runtime = tabRuntimesRef.current.get(runtimeTabId);
      const lastSubmittedText = runtime?.lastSubmittedText;
      if (lastSubmittedText) {
        void handleSendTurn(lastSubmittedText, undefined, {
          retryUserMessageId: runtime?.retryUserMessageId ?? null,
        });
      }
    },
    synthesizingEvidenceId,
    evidenceSynthesisError,
  };

  /**
   * D-05: clear removes only the active thread's messages. It must not append a context
   * boundary row instead — that would leave the transcript (and other threads) untouched.
   */
  const handleClearContext = async () => {
    tabRuntimesRef.current.patch(runtimeTabId, {
      pendingConfirmation: null,
    });

    // `/clear` is not a turn: it never reaches `assertConversationScope`, so a coordinator-owned
    // scope would delete the TEAM's visible messages from here. Deleting is durable, so refuse
    // with the same copy the send path uses instead of silently wiping another owner's rows.
    if (!scopeAdmitted) {
      appMessage.error('Phạm vi này do team coordinator sở hữu, không xoá từ khung chat được.');
      return;
    }

    let targetThreadId = activeTab?.threadId || activeTabThreadId || thread?.id;
    if (!targetThreadId) {
      try {
        const tab = await ensureTurnTab();
        targetThreadId = tab.threadId;
      } catch {
        const activeThread = await createOrGetThread(
          {
            scopeType: currentScope.type,
            entityId: currentScope.id,
            title: currentScope.title,
          },
          db
        );
        targetThreadId = activeThread.id;
      }
    }

    if (targetThreadId) {
      await clearThreadMessages(targetThreadId, db);
    }
    tabRuntimes.patch(activeTabId, { references: [] });
    appMessage.success('Đã xóa hội thoại của tab này');
  };

  /** D-05 single clear path: the composer and the toolbox delegate here (thread-scoped only). */
  const handleDeleteCurrentThread = () => {
    modal.confirm({
      title: 'Xóa tin nhắn cuộc trò chuyện này?',
      content: 'Toàn bộ nội dung trao đổi trong tab đang mở sẽ bị xóa khỏi lịch sử.',
      okText: 'Xóa tin nhắn',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        await handleClearContext();
      },
    });
  };

  const handleClearAllHistory = () => {
    modal.confirm({
      title: 'Xóa toàn bộ lịch sử AI?',
      content:
        'Hành động này sẽ xóa vĩnh viễn tất cả các cuộc trò chuyện và tin nhắn AI trên mọi phạm vi — toàn cục, tác vụ, dự án, và cả lịch sử hội thoại của Văn phòng AI (nhóm + trò chơi). Không thể hoàn tác.',
      okText: 'Xóa sạch tất cả',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        await clearAllChatHistory(db);
        for (const runtime of Object.values(tabRuntimesRef.current.getSnapshot())) {
          tabRuntimesRef.current.discard(runtime.tabId);
        }
        setClarifyByTab({});
        setRoutedScopeByTab({});
        try {
          await ensureTurnTab();
        } catch (err) {
          logAiChatError('Failed to rebuild chat tabs after history reset', err);
        }
        appMessage.success('Đã xóa sạch toàn bộ lịch sử trò chuyện AI');
      },
    });
  };

  const handleRetry = () => {
    if (policyState === 'blocked') {
      appMessage.error('Chưa có quyền dùng Chat. Liên hệ admin để được cấp quyền.');
      return;
    }
    const key = conversationKeyForTab(runtimeTabId);
    // Never had a turn on this conversation ⇒ nothing to retry (peek never materializes).
    if (!registry.peek(key)) return;
    void (async () => {
      // MEDIUM-4: a retry is a turn too. Without its own marker, an app exit mid-retry leaves the
      // tab looking like the previous FAILURE (`— Lỗi`) instead of "Bị gián đoạn", and the
      // checkpoint the interrupted retry needs never existed.
      const retryTurnId = crypto.randomUUID();
      const writeCheckpoint = (next: ChatTabCheckpoint | undefined) =>
        updateChatTab(runtimeTabId, { checkpoint: next }, db).catch((error) =>
          logAiChatError('Retry checkpoint write failed', error)
        );
      // Same rule as the send path, and registered BEFORE the write for the same reason: the row
      // commit wakes the live query, so a render between the commit and an `add()` would see a
      // marker nobody owns. Without this the whole retry reads "Bị gián đoạn" and offers a dismiss
      // that erases the marker of the turn that is about to run. `finally` covers all four exits
      // below without repeating the delete in each.
      liveTurnIdsRef.current.add(retryTurnId);
      try {
        await writeCheckpoint({
          requestId: retryTurnId,
          step: 'streaming',
          startedAt: new Date().toISOString(),
          status: 'interrupted',
        });
        // The previous turn left `error` set; while the retry runs the tab must read as working,
        // not as still failed. `status` alone is not enough — the error card is rendered off
        // `error`, and `tabStatuses` lets a non-idle runtime status win over the checkpoint.
        tabRuntimesRef.current.patch(runtimeTabId, { status: 'processing', error: null });
        try {
          // Retry rides the queue as a normal turn, so a send right after it cannot hit
          // TURN_IN_PROGRESS. viewState.phase already paints preparing/queued/complete.
          const outcome = await registry.retry(key, { viewId: runtimeTabId });
          if (outcome.phase === 'complete') {
            tabRuntimesRef.current.patch(runtimeTabId, { retryUserMessageId: null });
          }
          setTurnRevision((prev) => prev + 1);
          // Same rule as the send path: an abort RESOLVES `{ phase: 'aborted' }`, so an app exit
          // during the retry is only visible here.
          if (outcome.phase === 'aborted' && outcome.reason === 'app-exit') return;
          await clearChatTabCheckpointIfOwned(runtimeTabId, retryTurnId, db).catch((error) =>
            logAiChatError('Retry checkpoint clear failed', error)
          );
        } catch (err) {
          if (isTurnAbortedError(err)) {
            // An app exit here must keep the marker for the same reason as the send path.
            if ((err as { reason?: string }).reason === 'app-exit') return;
            await clearChatTabCheckpointIfOwned(runtimeTabId, retryTurnId, db).catch(() => undefined);
            return;
          }
          logAiChatError('Retry error', err);
          await clearChatTabCheckpointIfOwned(runtimeTabId, retryTurnId, db).catch(() => undefined);
          patchTurnError('request_failed', 'Không thể hoàn tất phản hồi AI. Vui lòng thử lại.', runtimeTabId);
        }
      } finally {
        liveTurnIdsRef.current.delete(retryTurnId);
      }
    })();
  };

  // Auto-send prompt when opened from Command Palette with pendingPrompt
  useEffect(() => {
    if (open && pendingPrompt) {
      const promptToSend = pendingPrompt;
      clearPendingPrompt();
      setInternalScope({ type: 'global' });
      setCustomScope({ type: 'global' });
      setIsDetached(false);
      void handleSendTurn(promptToSend, { type: 'global' });
    }
  }, [open, pendingPrompt]);

  // Action chips event handlers per D-18
  const handleAddToChecklist = async (items: string[]) => {
    if (currentScope.type !== 'task' || !currentScope.id || items.length === 0) return;
    try {
      const task = await getTask(currentScope.id, db);
      if (!task) return;
      const existingChecklist = task.checklist || [];
      const newChecklist = [
        ...existingChecklist,
        ...items.map((text) => ({
          id: crypto.randomUUID(),
          text,
          done: false,
        })),
      ];
      await updateTask(task.id, { checklist: newChecklist }, db);
      appMessage.success(`Đã thêm ${items.length} mục vào Checklist`);
    } catch (err: any) {
      appMessage.error(`Không thể thêm vào Checklist: ${err?.message || err}`);
    }
  };

  const handleSaveStickyNote = async (content: string) => {
    try {
      const scopeType = currentScope.type;
      const entityType = (scopeType === 'task' || scopeType === 'cr' || scopeType === 'system') ? scopeType : undefined;
      await createNote(
        {
          entityType,
          entityId: entityType ? currentScope.id : undefined,
          title: `Ghi chú AI - ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          body: content,
        },
        db
      );
      appMessage.success('Đã lưu phản hồi vào Sticky Notes');
    } catch (err: any) {
      appMessage.error(`Không thể lưu ghi chú: ${err?.message || err}`);
    }
  };

  const handleRunClaudeCode = async () => {
    if (currentScope.type !== 'task' || !currentScope.id) return;
    try {
      const task = await getTask(currentScope.id, db);
      if (!task) return;
      await launchClaudeTerminal({ task, notify: (kind, text, extra) => appMessage[kind]({ content: text, ...(extra ?? {}) }) });
    } catch (err: any) {
      appMessage.error(`Lỗi khởi chạy Claude Code: ${err?.message || err}`);
    }
  };

  const knowledgeReady = knowledgeConfig.ready && knowledgeConfig.enabled && Boolean(knowledgeConfig.baseUrl);
  const mcpReady = mcpServers.some((server) => server.enabled);
  const standaloneConnectionStatus = knowledgeReady && mcpReady
    ? 'Knowledge · MCP sẵn sàng'
    : !knowledgeReady
      ? 'Knowledge Server chưa kết nối — mở Cài đặt AI'
      : 'MCP chưa có máy chủ nào được bật — mở Cài đặt AI';

  if (!open) return null;

  const handlePopoutAction = () => {
    if (onPopout) {
      onPopout();
    } else {
      void openAiPopout({
        type: currentScope.type,
        id: currentScope.id,
        title: currentScope.title,
      });
      onClose();
    }
  };

  return (
    <div
      style={{
        position: isDockedPanel || isPopoutWindow ? 'relative' : 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: isDockedPanel || isPopoutWindow ? 0 : undefined,
        width: isDockedPanel || isPopoutWindow ? '100%' : isMobile ? '100vw' : width,
        height: isDockedPanel || isPopoutWindow ? '100%' : undefined,
        zIndex: isDockedPanel || isPopoutWindow ? 1 : isPinned && !isMobile ? 100 : 1200,
        backgroundColor: token.colorBgContainer,
        borderLeft: isDockedPanel || isPopoutWindow ? 'none' : `1px solid ${token.colorBorderSecondary}`,
        boxShadow: isDockedPanel || isPopoutWindow || (isPinned && !isMobile) ? 'none' : '-2px 0 8px rgba(0,0,0,0.15)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {contextHolder}
      {/* Left border drag handle (desktop drawer only, not when docked in panel) */}
      {!isMobile && !isPopoutWindow && !isDockedPanel && (
        <div
          data-testid="ai-chat-resizer"
          onMouseDown={handleMouseDown}
          style={{
            position: 'absolute',
            left: -4,
            top: 0,
            bottom: 0,
            width: 8,
            cursor: 'col-resize',
            zIndex: 10,
          }}
        />
      )}

      {/* Chat Header with Drawer-level Scope */}
      <ChatHeader
        isStandalone={isStandaloneChat}
        currentScope={currentScope}
        onOpenScopePicker={isStandaloneChat ? undefined : () => setScopeModalOpen(true)}
        onDetachScope={isStandaloneChat ? undefined : () => {
          setIsDetached(true);
          setInternalScope({ type: 'global' });
          setCustomScope({ type: 'global' });
        }}
        isPinned={isPinned}
        onTogglePin={isStandaloneChat ? undefined : () => onTogglePin?.()}
        onClearAllHistory={handleClearAllHistory}
        onDeleteCurrentThread={handleDeleteCurrentThread}
        onOpenDebug={isStandaloneChat ? undefined : () => setIsDebugModalOpen(true)}
        onPopout={isStandaloneChat || isPopoutWindow ? undefined : handlePopoutAction}
        onOpenInstructions={isStandaloneChat ? undefined : () => setIsInstructionsOpen(true)}
        onClose={onClose}
        onOpenSettings={onOpenSettings}
        connectionStatus={isStandaloneChat ? standaloneConnectionStatus : undefined}
      />

      {/* Chrome-like Multi-Tab Bar for All Scopes */}
      {displayTabs.length > 0 && (
        <ChatTabBar
          tabs={displayTabs}
          activeTabId={activeTabId}
          onSelectTab={handleSelectTab}
          onAddTab={handleAddTab}
          onCloseTab={handleCloseTab}
          onRenameTab={handleRenameTab}
          onReorderTabs={handleReorderTabs}
          tabStatuses={tabStatuses}
          onDismissInterrupted={handleDismissInterrupted}
        />
      )}

      {!isStandaloneChat && (
        <ScopePickerModal
          open={scopeModalOpen}
          onClose={() => setScopeModalOpen(false)}
          currentScope={currentScope}
          onSelectScope={(newScope) => {
            if (newScope.type === 'global') {
              setIsDetached(true);
              setInternalScope({ type: 'global' });
              setCustomScope({ type: 'global' });
            } else {
              setIsDetached(false);
              setInternalScope(newScope);
              setCustomScope(newScope);
            }
          }}
          db={db}
        />
      )}

      <AIDebugModal
        open={isDebugModalOpen}
        onClose={() => setIsDebugModalOpen(false)}
      />

      <AITaskPlannerInstructionsModal
        open={isInstructionsOpen}
        onClose={() => setIsInstructionsOpen(false)}
      />

      <McpSettingsModal
        open={isMcpModalOpen}
        onClose={() => setIsMcpModalOpen(false)}
        db={db}
        onSettingsChange={reloadMcpServers}
        onOpenSettings={onOpenSettings}
      />

      <OracleSqlclSettingsModal
        open={isOracleModalOpen}
        onClose={() => setIsOracleModalOpen(false)}
        db={db}
        onConfigChange={reloadOracleConfig}
      />

      <SshFsSettingsModal
        open={isSshFsModalOpen}
        onClose={() => setIsSshFsModalOpen(false)}
        db={db}
        onConfigChange={reloadSshFsConfig}
      />

      {activeRoutedScope && hasMeaningfulRoutedScope(activeRoutedScope.routedScope) && (
        <div style={{ padding: '0 14px' }}>
          <ScopeChipsBar
            routedScope={activeRoutedScope.routedScope!}
            onEditScope={() => setScopeModalOpen(true)}
            readOnly={isStandaloneChat}
          />
        </div>
      )}

      {/* One shared renderer (D-01/D-02). Only scope, prompts and host callbacks differ. */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <AiChatWidget
          scope={{
            kind: 'chat',
            threadId: activeThreadId ?? '',
            scopeKey: activeTabId,
            label: `${currentScope.type} · ${currentScope.title ?? activeTab?.title ?? ''}`,
          }}
          messages={messages}
          db={db}
          turn={{
            status: turnStatusForPaint(
              activeTurnRuntime?.getStatus(),
              activeUiSignal.running,
              activeUiSignal.phase === 'preparing' || activeUiSignal.queuedCount > 0
            ),
            streamingText: activeRuntime?.streamingText ?? '',
            streamingStatusLabel: activeRuntime?.streamingStatus ?? null,
            toolLimitRounds: activeTurnRuntime?.getToolLimitRounds() ?? null,
            pendingApproval: activeRuntime?.pendingConfirmation
              ? {
                  toolName: activeRuntime.pendingConfirmation.toolName,
                  summary: activeRuntime.pendingConfirmation.summary,
                }
              : null,
            queuedCount: activeUiSignal.queuedCount,
          }}
          onSubmit={(text) => handleSendTurn(text)}
          onStop={handleStopGeneration}
          onResolveApproval={handleConfirmAction}
          onRetry={handleRetry}
          error={activeRuntime?.error ? { code: activeRuntime.error.code, message: activeRuntime.error.message } : null}
          toolbox={{
            selectedModel: resolveActiveModel(),
            availableModels:
              policyState === 'active' && devicePolicy?.allowedModels.length
                ? devicePolicy.allowedModels.filter((model) => availableModels.length === 0 || availableModels.includes(model))
                : availableModels,
            onModelChange: handleModelChange,
            onRefreshModels: handleRefreshModels,
            isRefreshingModels,
            mcpEnabled: currentTabMcpEnabled,
            onToggleMcpEnabled: (tabId) => { void handleToggleMcpEnabled(tabId); },
            mcpServers,
            onToggleMcpServer: (id, enabled) => {
              void handleToggleMcpServer(id, enabled);
            },
            onToggleAllMcpServers: (enabled) => {
              void handleToggleAllMcpServers(enabled);
            },
            onOpenMcpSettings: () => setIsMcpModalOpen(true),
            onOpenOracleSettings: () => setIsOracleModalOpen(true),
            oracleToolEnabled,
            onOpenSshFsSettings: () => setIsSshFsModalOpen(true),
            sshFsToolEnabled,
          }}
          quickPrompts={isStandaloneChat ? STANDALONE_QUICK_PROMPTS : DRAWER_QUICK_PROMPTS}
          onClearThread={handleDeleteCurrentThread}
          onClearAllHistory={handleClearAllHistory}
          emptyState={
            isStandaloneChat
              ? STANDALONE_EMPTY_STATE
              : {
                  heading: `Trợ lý AI ${APP_NAME}`,
                  body: 'Đặt câu hỏi về tác vụ hiện tại, phân tích tiến độ, gợi ý checklist hoặc tra cứu tài liệu đính kèm. Nhập câu hỏi bên dưới để bắt đầu.',
                }
          }
          toolEvents={activeToolEvents}
          placeholder={
            activeRuntime?.pendingConfirmation
              ? 'Gõ "yes" để xác nhận hoặc "no" để từ chối...'
              : 'Nhập câu hỏi cho trợ lý AI...'
          }
          {...(onOpenSettings ? { onOpenSettings } : {})}
          {...(activeRuntime?.references ? { attachedFiles: activeRuntime.references } : {})}
          onAttachFile={handleAttachFile}
          onAttachFiles={handleAttachFiles}
          onRemoveFile={handleRemoveFile}
          {...(isStandaloneChat ? { isStandaloneChat } : {})}
          autoFocus={open}
          externalValue={externalInputValue ?? undefined}
          onExternalValueConsumed={() => setExternalInputValue(null)}
          draft={activeRuntime ? activeRuntime.draft : unseededDraft}
          onDraftChange={(next) => {
            draftCarryRef.current = { tabId: activeTabId, text: next };
            if (tabRuntimesRef.current.get(activeTabId)) {
              tabRuntimesRef.current.patch(activeTabId, { draft: next });
            } else {
              setUnseededDraft(next);
            }
          }}
          // Drawer business, rendered by the shared surface but owned here.
          transcriptExtensions={
            isRemoteScope ? (
              <div style={{ padding: '0 16px 8px' }}>
                <RemoteCitationChips
                  citations={parseRemoteCitationRefs(
                    [...messages].reverse().find((m) => m.role === 'assistant')?.content ?? ''
                  )}
                  onActivate={(citation) => void handleRemoteCitationActivate(citation)}
                />
              </div>
            ) : undefined
          }
          messageListExtensions={{
            scrollTrigger,
            ...(groundedCallbacks ? { groundedCallbacks } : {}),
            transientClarifyMessage: clarifyByTab[activeTabId] ?? null,
            onCancelClarify: () => setTransientClarifyMessage(activeTabId, null),
            canAddToChecklist: !isStandaloneChat && currentScope.type === 'task',
            canSaveStickyNote: !isStandaloneChat,
            canRunClaudeCode: !isStandaloneChat && currentScope.type === 'task',
            ...(isStandaloneChat
              ? {}
              : {
                  onAddToChecklist: handleAddToChecklist,
                  onSaveStickyNote: handleSaveStickyNote,
                  onRunClaudeCode: handleRunClaudeCode,
                }),
          }}
          statusExtensions={
            <>
              {activeRuntime?.status === 'interrupted' && (
                <div style={{ width: '100%', padding: '0 12px 6px', boxSizing: 'border-box' }}>
                  <InterruptedBanner
                    message="Yêu cầu trước bị gián đoạn khi ứng dụng đóng."
                    onContinue={() => {
                      tabRuntimes.patch(activeTabId, { status: 'idle' });
                      if (activeRuntime.draft) void handleSendTurn(activeRuntime.draft);
                    }}
                    onDiscard={() => tabRuntimes.patch(activeTabId, { status: 'idle', draft: '' })}
                  />
                </div>
              )}
            </>
          }
        />
      </div>

      {/* Citation preview stays Drawer-owned (ANSWER-07, D-10). */}
      <QuickPreviewDrawer
        open={Boolean(activePreviewCitation)}
        docId={activePreviewCitation?.documentId ?? null}
        onClose={() => setActivePreviewCitation(null)}
        sectionAnchor={activePreviewCitation?.sectionAnchor ?? undefined}
        lineRange={
          activePreviewCitation
            ? { start: activePreviewCitation.lineStart, end: activePreviewCitation.lineEnd }
            : undefined
        }
        citedSnapshotId={activePreviewCitation?.snapshotId ?? undefined}
        citedExcerpt={activePreviewCitation?.citedExcerpt ?? undefined}
        relevanceReason={activePreviewCitation?.relevanceReason ?? undefined}
        citedContentHash={activePreviewCitation?.publishedContentHash ?? undefined}
        citationAuthority={activePreviewCitation?.authority ?? undefined}
        snapshotAvailable={true}
        db={db}
      />
    </div>
  );
};
