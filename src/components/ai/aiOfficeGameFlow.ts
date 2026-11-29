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
