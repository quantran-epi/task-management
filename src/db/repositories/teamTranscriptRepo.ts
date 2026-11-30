import { db as defaultDb, type TaskPlannerDatabase } from '../index';
import type { ChatMessage, ChatRole, ChatThread, ChatTokenUsage } from '../../types/models';
import {
  ReplyValidationError,
  appendTeamMessageRow,
  validateReplyTarget,
  type AppendForExistingInput,
} from '../../services/ai/office/teamEventLog';
import {
  ASSIGNMENT_HISTORY_CAP,
  BATCH_HISTORY_LIMIT,
  RECENT_WINDOW_TURNS,
  type AiTeamAssignmentRunStatus,
  type AiTeamAssignmentStopReason,
  type AiTeamBatchPlanDecision,
} from '../../types/aiOffice';
import type { BM25Document } from '../../utils/bm25';
import { generateId } from '../../utils/uuid';
import { createOrGetThread } from './chatRepo';
import { notifyAIChatSync } from '../../services/ai/aiSyncChannel';
import { maskChatText, sanitizeChatRow } from '../../services/ai/dlp/chatDlp';

/**
 * Re-exported so the coordinator has ONE import site for the transcript + its
 * post-commit notification (`finalizeAttempt` owns the notify, 37-03).
 */
export { notifyAIChatSync };

/**
 * 261130-hhd Phase 1: every transcript/log/cursor write must name ONE owner database.
 * An explicit foreign instance is a programming error; fail before any add/update/delete
 * instead of splitting the chat row and its projection across two stores.
 */
export class DbOwnerMismatchError extends Error {
  readonly code = 'DB_OWNER_MISMATCH';

  constructor(helper: string) {
    super(`${helper}: DB_OWNER_MISMATCH — caller passed a foreign database instance`);
    this.name = 'DbOwnerMismatchError';
  }
}

export function assertDbOwner(helper: string, owner: TaskPlannerDatabase, candidate: TaskPlannerDatabase): void {
  if (candidate !== owner) throw new DbOwnerMismatchError(helper);
}

/** `''`/whitespace is an absent quote, never a reply address. */
export function normalizeReplyToId(replyToId: string | undefined): string | undefined {
  const normalized = replyToId?.trim();
  return normalized ? normalized : undefined;
}

/**
 * Team transcript persistence (D-07, D-10, D-11, D-17, D-29, D-31).
 *
 * A thin layer over the existing `chatMessages` table — no duplicate message table, so
 * `ChatMessageList`, the BM25 mapping and backup coverage keep working unchanged.
 */

export interface SaveTeamMessageInput {
  threadId: string;
  role: ChatRole;
  content: string;
  agentId?: string | undefined;
  agentName?: string | undefined;
  agentKind?: 'lead' | 'employee' | undefined;
  messageKind?: 'instruction' | 'report' | 'synthesis' | 'plan' | undefined;
  /** CR-06: the employee an instruction row is assigned to (display attribution stays the lead). */
  targetAgentId?: string | undefined;
  tokenUsage?: ChatTokenUsage | undefined;
  attachments?: string[] | undefined;
  // Phase 37 D-22 links; each is spread only when defined so existing rows stay byte-identical.
  batchId?: string | undefined;
  assignmentId?: string | undefined;
  attemptNo?: number | undefined;
  runStatus?: AiTeamAssignmentRunStatus | undefined;
  stopReason?: AiTeamAssignmentStopReason | undefined;
  incomplete?: boolean | undefined;
  supersededByMessageId?: string | undefined;
  supersededAt?: string | undefined;
  /** 37.1 R14: the message this row answers. */
  replyToId?: string | undefined;
}

/**
 * D-17: `buildScopeKey('team', teamId)` yields `team:<teamId>`, so reactivating an idle team
 * resolves the same thread and its transcript accumulates instead of resetting.
 */
export async function ensureTeamThread(
  teamId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatThread> {
  const team = await db.aiTeams.get(teamId);
  if (!team) throw new Error(`Không tìm thấy nhóm: ${teamId}`);
  return createOrGetThread({ scopeType: 'team', entityId: teamId, title: team.name }, db);
}

/** Phase 37 D-22: spread only the link fields that are present, matching the attribution idiom. */
function linkFields(
  input: Partial<
    Pick<
      ChatMessage,
      | 'batchId'
      | 'assignmentId'
      | 'attemptNo'
      | 'runStatus'
      | 'stopReason'
      | 'incomplete'
      | 'supersededByMessageId'
      | 'supersededAt'
    >
  >
): Pick<
  ChatMessage,
  | 'batchId'
  | 'assignmentId'
  | 'attemptNo'
  | 'runStatus'
  | 'stopReason'
  | 'incomplete'
  | 'supersededByMessageId'
  | 'supersededAt'
> {
  return {
    ...(input.batchId ? { batchId: input.batchId } : {}),
    ...(input.assignmentId ? { assignmentId: input.assignmentId } : {}),
    ...(input.attemptNo !== undefined ? { attemptNo: input.attemptNo } : {}),
    ...(input.runStatus ? { runStatus: input.runStatus } : {}),
    ...(input.stopReason ? { stopReason: input.stopReason } : {}),
    ...(input.incomplete !== undefined ? { incomplete: input.incomplete } : {}),
    ...(input.supersededByMessageId
      ? { supersededByMessageId: input.supersededByMessageId }
      : {}),
    ...(input.supersededAt ? { supersededAt: input.supersededAt } : {}),
  };
}

/**
 * Legacy chat-only writer for transcript rows with NO team routing projection. Phase 1
 * unified sends use `dualWriteTeamMessage` (or `saveRuntimeTeamMessage`) so every chat row
 * gets its log row in the same transaction. Do not use this helper for team messages.
 */
export async function saveTeamMessage(
  input: SaveTeamMessageInput,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage> {
  const replyToId = normalizeReplyToId(input.replyToId);
  const now = new Date().toISOString();
  // Masked once here, no clamping: `TeamMessage.content` has no schema max, so a clamp would
  // silently truncate a team message (chatDlp's `masked(text, max)` is grounding-only).
  // `SaveTeamMessageInput` carries no `generatedFiles`/`grounding`, so `content` is the whole
  // surface here — do not widen this input without routing it through `sanitizeChatRow`.
  const content = maskChatText(input.content, 'chat_body');
  const message: ChatMessage = {
    id: generateId(),
    threadId: input.threadId,
    role: input.role,
    content,
    createdAt: now,
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentName ? { agentName: input.agentName } : {}),
    ...(input.agentKind ? { agentKind: input.agentKind } : {}),
    ...(input.messageKind ? { messageKind: input.messageKind } : {}),
    ...(input.targetAgentId ? { targetAgentId: input.targetAgentId } : {}),
    ...(replyToId ? { replyToId } : {}),
    ...(input.tokenUsage ? { tokenUsage: input.tokenUsage } : {}),
    ...(input.attachments && input.attachments.length > 0
      ? { attachments: [...input.attachments] }
      : {}),
    ...linkFields(input),
  };

  await db.transaction('rw', [db.chatMessages, db.chatThreads], async () => {
    // gated via maskChatText (Task 3.1)
    await db.chatMessages.add(message);
    await db.chatThreads.update(input.threadId, { updatedAt: now });
  });

  notifyAIChatSync({ type: 'message_saved', threadId: input.threadId });
  return message;
}

import type { SaveMessageInput } from './chatRepo';
import { ChatMessageGroundingSchema } from '../../services/ai/groundedAnswerSchemas';

export type SaveRuntimeTeamMessageInput = SaveMessageInput & {
  /** 261130-hhd: explicit owner; the runtime's `deps.db` must be this same instance. */
  ownerDb?: TaskPlannerDatabase | undefined;
  teamId: string;
  from: string;
  to: string[];
  kind?: AppendForExistingInput['kind'] | undefined;
  assignmentId?: string | undefined;
  deliversMessageId?: string | undefined;
  replyToId?: string | undefined;
}

/**
 * 261130-frt: the runtime `saveMessage` seam's chat row plus its routing projection, in one
 * transaction. Mirrors `chatRepo.saveMessage` field-for-field so grounding/generated files do
 * not disappear from the transcript.
 */
export async function saveRuntimeTeamMessage(
  input: SaveRuntimeTeamMessageInput,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage> {
  assertDbOwner('saveRuntimeTeamMessage', input.ownerDb ?? db, db);
  const replyToId = normalizeReplyToId(input.replyToId);
  if (input.grounding !== undefined) {
    const parsed = ChatMessageGroundingSchema.safeParse(input.grounding);
    if (!parsed.success) {
      const error = new Error(`Malformed message grounding: ${parsed.error.message}`);
      (error as Error & { code: string }).code = 'INVALID_GROUNDING';
      throw error;
    }
  }
  const now = new Date().toISOString();
  // The SAME gate `chatRepo.saveMessage` uses. Masking `content` alone (Task 3.1) left
  // `generatedFiles[].content` and `grounding` raw, and both land in the backup.
  // `sanitizeChatRow` masks once, so it replaces the hand-rolled `maskChatText` call.
  const sanitized = sanitizeChatRow({
    content: input.content,
    ...(input.generatedFiles ? { generatedFiles: input.generatedFiles } : {}),
    ...(input.grounding ? { grounding: input.grounding } : {}),
  });
  const row: ChatMessage = {
    id: generateId(),
    threadId: input.threadId,
    role: input.role,
    content: sanitized.content,
    createdAt: now,
    ...(input.isContextBoundary ? { isContextBoundary: true } : {}),
    ...(typeof input.durationMs === 'number' ? { durationMs: input.durationMs } : {}),
    ...(input.tokenUsage ? { tokenUsage: input.tokenUsage } : {}),
    ...(sanitized.generatedFiles && sanitized.generatedFiles.length > 0
      ? { generatedFiles: sanitized.generatedFiles }
      : {}),
    ...(input.attachments && input.attachments.length > 0
      ? { attachments: [...input.attachments] }
      : {}),
    ...(sanitized.grounding ? { grounding: sanitized.grounding } : {}),
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentName ? { agentName: input.agentName } : {}),
    ...(input.agentKind ? { agentKind: input.agentKind } : {}),
    ...(input.messageKind ? { messageKind: input.messageKind } : {}),
    ...(replyToId ? { replyToId } : {}),
  };
  await db.transaction('rw', [db.chatMessages, db.chatThreads, db.teamMessages], async () => {
    // gated via sanitizeChatRow (Task 3.5)
    await db.chatMessages.add(row);
    await db.chatThreads.update(input.threadId, { updatedAt: now });
    // The projection copies `row.content`, already masked above.
    await appendProjectionInTransaction(row, { ...input, replyToId }, db, db);
  });
  notifyAIChatSync({ type: 'message_saved', threadId: input.threadId });
  return row;
}

export interface DualWriteTeamMessageInput extends SaveTeamMessageInput {
  /** 261130-hhd: explicit owner; a foreign instance is refused before either write. */
  ownerDb?: TaskPlannerDatabase | undefined;
  teamId: string;
  from: string;
  to: string[];
  logKind?: AppendForExistingInput['kind'];
  logAssignmentId?: string | undefined;
  logDeliversMessageId?: string | undefined;
  skipLog?: boolean | undefined;
}


/**
 * 261130-frt: one chat row and its routing projection, written in ONE `rw` transaction.
 * `replyToId` is validated against the chat row's thread before either insert, so a quote
 * from another conversation can never be rendered in this one. A team with no addressee
 * keeps the user's text in the transcript but writes no routing row (`skipLog`).
 */
export async function dualWriteTeamMessage(
  input: DualWriteTeamMessageInput,
  db: TaskPlannerDatabase = defaultDb
): Promise<{ chat: ChatMessage; log?: Awaited<ReturnType<typeof appendTeamMessageRow>> }> {
  assertDbOwner('dualWriteTeamMessage', input.ownerDb ?? db, db);
  const replyToId = normalizeReplyToId(input.replyToId);
  const now = new Date().toISOString();
  // ONE masked string feeds BOTH projections: the chat row and the routing log. Masking them
  // separately (or only one) is what made the log leak in the first place.
  // Like `saveTeamMessage`, this input carries no `generatedFiles`/`grounding`.
  const content = maskChatText(input.content, 'chat_body');
  const chat: ChatMessage = {
    id: generateId(),
    threadId: input.threadId,
    role: input.role,
    content,
    createdAt: now,
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentName ? { agentName: input.agentName } : {}),
    ...(input.agentKind ? { agentKind: input.agentKind } : {}),
    ...(input.messageKind ? { messageKind: input.messageKind } : {}),
    ...(input.targetAgentId ? { targetAgentId: input.targetAgentId } : {}),
    ...(replyToId ? { replyToId } : {}),
    ...(input.tokenUsage ? { tokenUsage: input.tokenUsage } : {}),
    ...(input.attachments && input.attachments.length > 0
      ? { attachments: [...input.attachments] }
      : {}),
    ...linkFields(input),
  };

  const log = await db.transaction(
    'rw',
    [db.chatMessages, db.chatThreads, db.teamMessages],
    async () => {
      // gated via maskChatText (Task 3.1)
      await db.chatMessages.add(chat);
      await db.chatThreads.update(input.threadId, { updatedAt: now });
      if (replyToId !== undefined && replyToId !== chat.id) {
        await validateReplyTarget(replyToId, input.threadId, input.teamId, db);
      }
      if (input.skipLog) return undefined;
      return appendTeamMessageRow(
        {
          id: chat.id,
          teamId: input.teamId,
          from: input.from,
          to: input.to,
          content,
          createdAt: chat.createdAt,
          ...(input.logKind !== undefined ? { kind: input.logKind } : {}),
          ...(input.attachments && input.attachments.length > 0
            ? { attachments: [...input.attachments] }
            : {}),
          ...(input.logAssignmentId !== undefined
            ? { assignmentId: input.logAssignmentId }
            : {}),
          ...(input.logDeliversMessageId !== undefined
            ? { deliversMessageId: input.logDeliversMessageId }
            : {}),
          ...(replyToId !== undefined ? { replyToId } : {}),
        },
        db
      );
    }
  );

  notifyAIChatSync({ type: 'message_saved', threadId: input.threadId });
  return { chat, ...(log !== undefined ? { log } : {}) };
}

/**
 * 261130-frt: append a routing row inside the CALLER's `rw` scope, which already includes
 * `teamMessages`. Used by `finalizeAttempt` and the runtime `saveMessage` hook — never nests a
 * transaction. The chat row is already persisted in that scope, so a reply is validated here.
 */
export async function appendProjectionInTransaction(
  row: ChatMessage,
  input: {
    teamId: string;
    from: string;
    to: string[];
    threadId?: string | undefined;
    kind?: AppendForExistingInput['kind'] | undefined;
    assignmentId?: string | undefined;
    deliversMessageId?: string | undefined;
    replyToId?: string | undefined;
  },
  db: TaskPlannerDatabase = defaultDb,
  ownerDb?: TaskPlannerDatabase | undefined
): Promise<void> {
  const owner = ownerDb ?? db;
  assertDbOwner('appendProjectionInTransaction', owner, db);
  const replyToId = normalizeReplyToId(input.replyToId);
  if (replyToId !== undefined) {
    if (replyToId === row.id) {
      throw new ReplyValidationError('REPLY_TO_NOT_FOUND', 'replyToId không thể trỏ tới chính tin nhắn này');
    }
    await validateReplyTarget(replyToId, input.threadId ?? row.threadId, input.teamId, db);
  }
  await appendTeamMessageRow(
    {
      id: row.id,
      teamId: input.teamId,
      from: input.from,
      to: input.to,
      content: row.content,
      createdAt: row.createdAt,
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(row.attachments && row.attachments.length > 0
        ? { attachments: [...row.attachments] }
        : {}),
      ...(input.assignmentId !== undefined ? { assignmentId: input.assignmentId } : {}),
      ...(input.deliversMessageId !== undefined
        ? { deliversMessageId: input.deliversMessageId }
        : {}),
      ...(replyToId !== undefined ? { replyToId } : {}),
    },
    db
  );
}

export interface InsertReportMessageInput
  extends Pick<
    ChatMessage,
    | 'id'
    | 'threadId'
    | 'content'
    | 'createdAt'
    | 'batchId'
    | 'assignmentId'
    | 'attemptNo'
    | 'runStatus'
    | 'stopReason'
    | 'incomplete'
  > {
  agentId: string;
  agentName: string;
}

/**
 * Phase 37 D-22: the one write a terminal attempt needs when the runtime wrote no row.
 *
 * Explicit input, NO transaction of its own and NO notification: `finalizeAttempt` calls it
 * inside its own `rw` scope, so the row commits atomically with the assignment transition and
 * `notifyAIChatSync` fires exactly once, after that transaction resolves.
 */
export async function insertReportMessage(
  input: InsertReportMessageInput,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage> {
  const message: ChatMessage = {
    id: input.id,
    threadId: input.threadId,
    role: 'assistant',
    // gated via maskChatText (Task 3.1)
    content: maskChatText(input.content, 'chat_body'),
    createdAt: input.createdAt,
    agentId: input.agentId,
    agentName: input.agentName,
    agentKind: 'employee',
    messageKind: 'report',
    ...linkFields(input),
  };
  await db.chatMessages.add(message);
  return message;
}

/**
 * Phase 37 D-12/D-23: the ONLY writer of `supersededByMessageId` / `supersededAt`.
 *
 * 37-03's `finalizeAttempt` deliberately never touches these two fields, so a superseded
 * report has exactly one writer. The row is patched, never deleted: the transcript keeps
 * every report and the ledger keeps every attempt; supersession is a link to what is current.
 * The FIRST supersession wins — re-superseding cannot repoint an already-stale row.
 */
export async function supersedeTeamMessage(
  messageId: string,
  supersededByMessageId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage | null> {
  if (messageId === supersededByMessageId) return null;
  const row = await db.chatMessages.get(messageId);
  if (!row) return null;
  if (row.supersededByMessageId !== undefined) return row;

  const updated: ChatMessage = {
    ...row,
    supersededByMessageId,
    supersededAt: new Date().toISOString(),
  };
  // No re-sanitize here: the row was read back from the DB, so it was already gated at creation
  // (Task 3.1). Masking again would double-mask.
  await db.chatMessages.put(updated);
  notifyAIChatSync({ type: 'message_saved', threadId: row.threadId });
  return updated;
}

async function readThreadMessages(
  threadId: string,
  db: TaskPlannerDatabase
): Promise<ChatMessage[]> {
  const rows = await db.chatMessages.where('threadId').equals(threadId).sortBy('createdAt');
  // Two messages can share a millisecond; fall back to the id so order is deterministic.
  // IN-06: unequal timestamps must order explicitly rather than lean on sort stability.
  return rows.sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id.localeCompare(b.id)
      : a.createdAt < b.createdAt
        ? -1
        : 1
  );
}

/**
 * WR-05/D-12: the newest synthesis row that is still current (not superseded).
 *
 * Re-synthesis supersession cannot depend on coordinator memory: a retry after a remount or
 * relaunch constructs a fresh coordinator, so the previous synthesis id must come from the
 * transcript. The caller keeps its in-memory id only as a fast path.
 */
export async function findCurrentSynthesisMessageId(
  threadId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<string | undefined> {
  const rows = await readThreadMessages(threadId, db);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.messageKind === 'synthesis' && row.supersededByMessageId === undefined) return row.id;
  }
  return undefined;
}

/**
 * D-10: the bounded recent window fed to `sanitizeHistoryTurns`.
 *
 * Superseded rows are dropped: `supersedeTeamMessage` already records that a newer row
 * replaced this one (a re-synthesis, a retried report), and the context window is the
 * CURRENT conversation, not the full history. A leader re-synthesizing would otherwise read
 * its own previous answer as if it were still true. Full history stays reachable through
 * `search_team_history` / `read_team_turn`.
 */
export async function listRecentTurns(
  threadId: string,
  n: number = RECENT_WINDOW_TURNS,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage[]> {
  const rows = await readThreadMessages(threadId, db);
  return rows.filter((row) => row.supersededByMessageId === undefined).slice(-n);
}

/** D-29: bounded answer to "every instruction ever given", newest first. */
export async function listAssignmentHistory(
  threadId: string,
  agentId: string,
  cap: number = ASSIGNMENT_HISTORY_CAP,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage[]> {
  const rows = await readThreadMessages(threadId, db);
  return rows
    .filter(
      (row) =>
        // CR-06: an instruction row is displayed as the lead's but targets this employee.
        (row.targetAgentId ? row.targetAgentId === agentId : row.agentId === agentId) &&
        (row.messageKind === 'instruction' || row.messageKind === 'report')
    )
    .reverse()
    .slice(0, cap);
}

export interface InterruptedAssignment {
  agentId: string;
  agentName: string;
  task: string;
  createdAt: string;
}

/**
 * D-19: an unfinished turn is *inferred*, never persisted.
 *
 * A `report` row is only written after a complete turn (`chatTurnRuntime` saves only
 * validated complete turns), so an `instruction` row with no later report from its
 * `targetAgentId` is exactly a turn that never finished — including one interrupted by a
 * relaunch or a restore. Nothing here writes, and no `chatTabs.status`/`ai*` column is
 * written to represent an in-flight turn (36-03 prohibition).
 *
 * Scope ceiling: this covers instruction/report turn pairs (the batch path). A mention
 * turn writes no instruction row, so it cannot be inferred this way; extending to mention
 * turns needs the user-message → report pairing that Phase 37's turn lifecycle owns.
 */
export async function listInterruptedAssignments(
  threadId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<InterruptedAssignment[]> {
  const rows = await readThreadMessages(threadId, db);
  const pending: Array<{ agentId: string; task: string; createdAt: string }> = [];

  rows.forEach((row, index) => {
    if (row.messageKind !== 'instruction' || !row.targetAgentId) return;
    // Index comparison mirrors `readThreadMessages` ordering, so a same-millisecond tie
    // is resolved the same way the transcript renders it. A report written earlier is stale.
    // WR-04: that tie-break sorts by id, so a report written in the SAME millisecond as its
    // instruction can land before it and look unanswered. Both rows carry `assignmentId`
    // (D-22), so pair on that when it is present — exact, and independent of ordering.
    const answered = rows.some((later, laterIndex) => {
      if (later.messageKind !== 'report' || later.agentId !== row.targetAgentId) return false;
      if (row.assignmentId !== undefined) return later.assignmentId === row.assignmentId;
      return laterIndex > index;
    });
    if (answered) return;
    pending.push({ agentId: row.targetAgentId, task: row.content, createdAt: row.createdAt });
  });

  if (pending.length === 0) return [];

  // The instruction row is attributed to the lead (D-31), so the affected agent's name
  // comes from the roster, not from the row. T-36-18: only names leave this function.
  const employees = await db.aiEmployees.bulkGet(pending.map((entry) => entry.agentId));
  return pending.map((entry, index) => ({
    ...entry,
    agentName: employees[index]?.name ?? 'Nhân viên',
  }));
}

/**
 * Cross-team read guard (T-34-07): the thread id comes from the caller's request-bound
 * context, never from model arguments, so a foreign turn id can never leak another team's data.
 */
export async function getTeamTurn(
  threadId: string,
  turnId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatMessage | undefined> {
  const row = await db.chatMessages.get(turnId);
  if (!row || row.threadId !== threadId) return undefined;
  return row;
}

/** D-11: BM25 source data for the team's own transcript. */
export async function buildTeamBm25Docs(
  threadId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<BM25Document[]> {
  const rows = await readThreadMessages(threadId, db);
  return rows.map((row) => ({
    id: row.id,
    title: row.agentName ?? (row.role === 'user' ? 'Người dùng' : 'Trợ lý'),
    tags: [row.messageKind ?? row.role],
    body: row.content,
    updatedAt: row.createdAt,
  }));
}

/** One finished batch, flattened for the leader's prompt. */
export interface BatchHistoryEntry {
  batchIndex: number;
  userRequest: string;
  planDecision: AiTeamBatchPlanDecision;
  startedAt: string;
  endedAt?: string | undefined;
  assignments: Array<{
    agentName: string;
    task: string;
    runStatus: AiTeamAssignmentRunStatus;
  }>;
}

/**
 * The leader's structured memory of finished batches, newest first.
 *
 * The transcript window is 10 rows, which a two-agent batch consumes in one go, so the
 * leader used to forget what it had already delegated. This is the same fact in a form that
 * does not grow with conversation length: which request opened the batch, whether the plan
 * was approved, and what each agent was asked and how it ended.
 *
 * Only CLOSED batches: an open batch is already in `[HIỆN TRẠNG LÔ ĐANG CHẠY]`, and listing
 * it twice would make the leader think two batches were running.
 */
export async function listRecentBatches(
  threadId: string,
  limit: number = BATCH_HISTORY_LIMIT,
  db: TaskPlannerDatabase = defaultDb
): Promise<BatchHistoryEntry[]> {
  const batches = await db.aiTeamBatches.where('threadId').equals(threadId).toArray();
  const closed = batches
    .filter((batch) => batch.endedAt !== undefined)
    .sort((a, b) => b.batchIndex - a.batchIndex)
    .slice(0, Math.max(0, limit));
  if (closed.length === 0) return [];

  // One query for every batch's assignments — a per-batch read would be N+1.
  const assignments = await db.aiTeamAssignments
    .where('batchId')
    .anyOf(closed.map((batch) => batch.id))
    .toArray();
  const byBatch = new Map<string, typeof assignments>();
  for (const row of assignments) {
    const bucket = byBatch.get(row.batchId);
    if (bucket) bucket.push(row);
    else byBatch.set(row.batchId, [row]);
  }

  return closed.map((batch) => {
    const rows = (byBatch.get(batch.id) ?? []).slice().sort((a, b) => {
      // Plan order: the queue order the user saw on the card.
      if (a.queuedAt !== b.queuedAt) return a.queuedAt < b.queuedAt ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    return {
      batchIndex: batch.batchIndex,
      userRequest: batch.userRequest,
      planDecision: batch.planDecision,
      startedAt: batch.startedAt,
      ...(batch.endedAt !== undefined ? { endedAt: batch.endedAt } : {}),
      assignments: rows.map((row) => ({
        agentName: row.agentName,
        task: row.task,
        runStatus: row.runStatus,
      })),
    };
  });
}
