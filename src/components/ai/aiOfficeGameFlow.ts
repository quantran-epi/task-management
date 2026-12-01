/**
 * Game-owned CEO command bridge. Every command goes through the existing team coordinator
 * (`coordinator.send`) — the game never writes assignment rows or calls delegate_batch.
 */
import type { TaskPlannerDatabase } from '../../db';
import { listLeads, listSkills } from '../../db/repositories/aiOfficeRepo';
import { listTeams } from '../../db/repositories/aiTeamRepo';
import { ensureTeamThread } from '../../db/repositories/teamTranscriptRepo';
import { getActiveTeamView } from '../../services/ai/office/activeTeamView';
import { getOrCreateRun, peekRun } from '../../services/ai/office/teamRunManager';
import { gameChatCursorKey } from '../../services/ai/office/gameChatCursor';
import { createTeamRunCoordinator } from '../../services/ai/office/teamRunCoordinator';
import { getNineRouterApiKey, getNineRouterConfig } from '../../services/ai/nineRouterTokenService';

export interface GameFlowContext {
  teamId: string;
  leaderId: string | undefined;
  hasCoordinator: boolean;
}

/** Resolve the team currently on screen, with a deterministic single-team fallback. */
export async function gameFlowContext(db: TaskPlannerDatabase): Promise<GameFlowContext> {
  const teams = await listTeams(db);
  const activeId = getActiveTeamView();
  const team = teams.find((row) => row.id === activeId) ?? teams[0];
  if (!team) return { teamId: '', leaderId: undefined, hasCoordinator: false };
  const leads = await listLeads(db);
  return {
    teamId: team.id,
    leaderId: leads.find((row) => row.id === team.leadId)?.id ?? team.leadId,
    hasCoordinator: Boolean(peekRun(db, team.id)),
  };
}

/** Plain text is addressed to the leader by the coordinator's own routing rule. */
export async function sendCeoCommand(
  db: TaskPlannerDatabase,
  text: string,
  correlation?: { replyToId?: string; assignmentId?: string }
): Promise<'started' | 'steered' | 'refused' | 'blocked'> {
  const context = await gameFlowContext(db);
  if (!context.teamId || !context.leaderId) return 'refused';
  const coordinator = peekRun(db, context.teamId) ?? await (async () => {
    const team = (await listTeams(db)).find((row) => row.id === context.teamId);
    if (!team) return undefined;
    const thread = await ensureTeamThread(team.id, db);
    const [apiKey, config, employees, skills, leads] = await Promise.all([
      getNineRouterApiKey(db), getNineRouterConfig(db),
      db.aiEmployees.toArray(), listSkills(db), listLeads(db),
    ]);
    if (!apiKey?.trim()) return undefined;
    return getOrCreateRun(db, team.id, thread.id, () => createTeamRunCoordinator({
      db, team,
      lead: leads.find((row) => row.id === team.leadId) ?? {
        id: team.leadId ?? '', name: 'Lead', role: 'Lead', capability: '', persona: '',
        model: config.defaultModel, createdAt: team.createdAt, updatedAt: team.updatedAt,
      },
      employees, skills,
      threadId: thread.id,
      model: config.defaultModel,
      endpoint: config.endpoint,
      apiKey,
      contextWindowTokens: config.contextWindowTokens,
    }));
  })();
  if (!coordinator) return 'blocked';
  return coordinator.send(text, undefined, correlation);
}

/**
 * Delete THIS team's game chat only — messages + the game thread itself. Never touches the real
 * team transcript (`team:<id>`), which `clearGameTeamTranscript` still owns.
 *
 * The thread row is removed too (not left empty): a reload then has no thread to resume, and the
 * next open creates a fresh one with a fresh conversation key, so no stale registry entry is
 * reused.
 */
export async function clearGameChatThread(
  db: TaskPlannerDatabase,
  teamId: string
): Promise<number> {
  // ponytail: scoping is via the thread row. If that row is already gone, its messages cannot be
  // attributed to a team any more (chatMessages has no scope column), so they are not swept here;
  // every other deleter (cascade, restore) removes row + messages together. Add a message-level
  // scope column only if orphans are ever observed in the wild.
  const threads = await db.chatThreads
    .filter((t) => t.scopeType === 'game' && t.scopeKey === `game:${teamId}`)
    .toArray();
  await db.transaction('rw', [db.chatMessages, db.chatThreads, db.settings], async () => {
    for (const thread of threads) {
      await db.chatMessages.where('threadId').equals(thread.id).delete();
      // The read cursor is keyed by thread id; leaving it behind would make a re-created thread
      // with the same id inherit another conversation's read position.
      await db.settings.delete(gameChatCursorKey(thread.id));
      await db.chatThreads.delete(thread.id);
    }
  });
  return threads.length;
}

/** Clear BOTH projections of a team transcript + cursors, in one transaction. */
export async function clearGameTeamTranscript(
  db: TaskPlannerDatabase,
  teamId: string
): Promise<void> {
  await db.transaction('rw', [db.chatThreads, db.chatMessages, db.teamMessages, db.teamReadCursors], async () => {
    const threadIds = await db.chatThreads.where('entityId').equals(teamId).primaryKeys();
    await db.chatMessages.where('threadId').anyOf(threadIds).delete();
    await db.teamMessages.where('teamId').equals(teamId).delete();
    await db.teamReadCursors.filter((row) => row.teamId === teamId).delete();
  });
}

/** Leader skill/profile for the rail — real staff rows only, no fabricated skills. */
export async function gameLeaderSkills(db: TaskPlannerDatabase): Promise<Record<string, string>> {
  const [skills, employees] = await Promise.all([listSkills(db), db.aiEmployees.toArray()]);
  const names = new Map(skills.map((row) => [row.id, row.name]));
  const result: Record<string, string> = {};
  for (const employee of employees) {
    if (employee.skillId && names.has(employee.skillId)) result[employee.id] = names.get(employee.skillId)!;
  }
  return result;
}
