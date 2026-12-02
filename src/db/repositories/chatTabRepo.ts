import { db as defaultDb, type TaskPlannerDatabase } from '../index';
import type { ChatScopeType, ChatTab, ChatThread } from '../../types/models';
import { generateId } from '../../utils/uuid';
import { notifyAIChatSync } from '../../services/ai/aiSyncChannel';

const DEFAULT_CHAT_TITLE = '💬 Cuộc trò chuyện';

type ChatScopeInput = {
  scopeType: ChatScopeType;
  scopeKey: string;
  entityId?: string | undefined;
};

type CreateChatTabInput = ChatScopeInput & {
  title?: string | undefined;
  config?: ChatTab['config'];
};

function ordinaryTabs(tabs: ChatTab[]): ChatTab[] {
  return [...tabs].sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
}

/**
 * Maps a scope key to its thread scope. `cr`, `system` and `team` are whitelisted explicitly
 * so those threads can never fall back to the shared `global` thread (T-31.2-11, T-34-03).
 * Legacy `project:`/`milestone:` keys were purged by the V16 upgrade, so the `global`
 * fallback is now only a defensive path for unknown prefixes.
 */
export function threadScopeParts(scopeKey: string, fallback?: ChatScopeInput): Pick<ChatThread, 'scopeType' | 'entityId'> {
  const [scopeType, entityId] = scopeKey.split(':', 2);
  if (scopeKey === 'global') return { scopeType: 'global' };
  if (fallback) return { scopeType: fallback.scopeType, ...(fallback.entityId ? { entityId: fallback.entityId } : {}) };
  if (scopeType === 'task' || scopeType === 'cr' || scopeType === 'system' || scopeType === 'document' || scopeType === 'team' || scopeType === 'remote' || scopeType === 'game') {
    return { scopeType, ...(entityId ? { entityId } : {}) };
  }
  return { scopeType: 'global' };
}

async function ensureOrdinaryThread(
  input: CreateChatTabInput,
  db: TaskPlannerDatabase,
  now: string
): Promise<{ thread: ChatThread; tabs: ChatTab[] }> {
  const tabs = await listTabsByScope(input.scopeKey, db);
  const existing = ordinaryTabs(tabs);
  const order = existing.length;
  const id = generateId();
  const title = input.title?.trim() || `${DEFAULT_CHAT_TITLE} #${order + 1}`;
  const thread: ChatThread = {
    id,
    scopeKey: `${input.scopeKey}:chat:${id}`,
    ...threadScopeParts(input.scopeKey, input),
    title,
    createdAt: now,
    updatedAt: now,
  };
  const tab: ChatTab = {
    id,
    threadId: thread.id,
    scopeKey: input.scopeKey,
    type: 'chat',
    title,
    order,
    active: tabs.length === 0,
    ...(input.config ? { config: input.config } : {}),
    createdAt: now,
    updatedAt: now,
  };
  return { thread, tabs: [...tabs, tab] };
}

export async function listTabsByScope(scopeKey: string, db: TaskPlannerDatabase = defaultDb): Promise<ChatTab[]> {
  return db.chatTabs.where('scopeKey').equals(scopeKey).sortBy('order');
}

export async function getActiveTab(scopeKey: string, db: TaskPlannerDatabase = defaultDb): Promise<ChatTab | undefined> {
  return (await listTabsByScope(scopeKey, db)).find((tab) => tab.active) ?? (await listTabsByScope(scopeKey, db))[0];
}

export async function createChatTab(input: CreateChatTabInput, db: TaskPlannerDatabase = defaultDb): Promise<ChatTab> {
  const now = new Date().toISOString();
  const { thread, tabs } = await ensureOrdinaryThread(input, db, now);
  const tab = tabs[tabs.length - 1];
  if (!tab) throw new Error('Unable to create chat tab');
  await db.transaction('rw', [db.chatThreads, db.chatTabs], async () => {
    await db.chatThreads.add(thread);
    if (tab.active) {
      await db.chatTabs.where('scopeKey').equals(input.scopeKey).modify({ active: false });
    }
    await db.chatTabs.add(tab);
  });
  return tab;
}

/**
 * Returns the scope's active ordinary tab, creating exactly one when the scope has none (D-01).
 * Callers that can race (drawer bootstrap + a send path) must single-flight this per scope.
 */
export async function getOrCreateActiveChatTab(
  input: CreateChatTabInput,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatTab> {
  // Single transaction: reading the tab list and inserting the first tab outside one races the
  // drawer bootstrap against `createChatTab`, which leaves a scope with two active tabs (and two
  // concurrent writers for the first user message).
  return db.transaction('rw', [db.chatThreads, db.chatTabs], async () => {
    const tabs = await listTabsByScope(input.scopeKey, db);
    const existing = tabs.find((tab) => tab.active) ?? tabs[0];
    if (existing) return existing;

    const now = new Date().toISOString();
    // Adopt a legacy scope thread (the pre-tab conversation) instead of orphaning its history, but
    // only when no tab already owns it: chatTabs.threadId is unique, so the SDLC bootstrap may
    // have claimed the same legacy `project:<id>` thread first, and a second add would throw.
    const claimedThreadIds = new Set((await db.chatTabs.toArray()).map((tab) => tab.threadId));
    const scopedThreads = await db.chatThreads.where('scopeKey').equals(input.scopeKey).toArray();
    const legacy = scopedThreads.find((candidate) => !claimedThreadIds.has(candidate.id));
    const newId = generateId();
    const thread: ChatThread = legacy ?? {
      id: newId,
      // chatThreads.scopeKey is unique too: a claimed legacy thread means this key is taken.
      scopeKey: scopedThreads.length > 0 ? `${input.scopeKey}:chat:${newId}` : input.scopeKey,
      ...threadScopeParts(input.scopeKey, input),
      title: input.title?.trim() || `${DEFAULT_CHAT_TITLE} #1`,
      createdAt: now,
      updatedAt: now,
    };
    if (!legacy) await db.chatThreads.add(thread);

    const tab: ChatTab = {
      id: generateId(),
      threadId: thread.id,
      scopeKey: input.scopeKey,
      type: 'chat',
      title: thread.title || `${DEFAULT_CHAT_TITLE} #1`,
      order: 0,
      active: true,
      ...(input.config ? { config: input.config } : {}),
      createdAt: thread.createdAt,
      updatedAt: now,
    };
    // Clearing the siblings is what keeps one active tab per scope.
    await db.chatTabs.where('scopeKey').equals(input.scopeKey).modify({ active: false });
    await db.chatTabs.add(tab);
    return tab;
  });
}

export async function setActiveTab(scopeKey: string, tabId: string, db: TaskPlannerDatabase = defaultDb): Promise<ChatTab> {
  const tab = await db.chatTabs.get(tabId);
  if (!tab || tab.scopeKey !== scopeKey) throw new Error('Chat tab does not belong to scope');
  await db.transaction('rw', [db.chatTabs], async () => {
    await db.chatTabs.where('scopeKey').equals(scopeKey).modify({ active: false });
    await db.chatTabs.update(tabId, { active: true, updatedAt: new Date().toISOString() });
  });
  notifyAIChatSync({ type: 'tab_updated', tabId, scopeKey });
  return (await db.chatTabs.get(tabId)) as ChatTab;
}

/**
 * Clear a tab's checkpoint, but ONLY if it still belongs to `requestId`.
 *
 * The checkpoint is one slot per TAB and turns overlap (A parked on an approval while B queues),
 * so an unconditional clear lets the finishing turn erase the waiting turn's marker. Compare-and-
 * clear keeps ownership honest; a marker for another turn is not ours to remove.
 *
 * Returns whether it deleted, so a caller/test can tell "no longer ours" from "nothing to do".
 */
export async function clearChatTabCheckpointIfOwned(
  tabId: string,
  requestId: string,
  db: TaskPlannerDatabase = defaultDb
): Promise<boolean> {
  const tab = await db.chatTabs.get(tabId);
  if (!tab || tab.checkpoint?.requestId !== requestId) return false;
  await updateChatTab(tabId, { checkpoint: undefined }, db);
  return true;
}

export async function updateChatTab(
  tabId: string,
  patch: Partial<Pick<ChatTab, 'title' | 'config' | 'checkpoint' | 'status'>>,
  db: TaskPlannerDatabase = defaultDb
): Promise<ChatTab> {
  const tab = await db.chatTabs.get(tabId);
  if (!tab) throw new Error('Chat tab not found');
  const now = new Date().toISOString();
  const title = patch.title?.trim() || tab.title;
  await db.transaction('rw', [db.chatTabs, db.chatThreads], async () => {
    await db.chatTabs.update(tabId, { ...patch, title, updatedAt: now });
    await db.chatThreads.update(tab.threadId, { title, updatedAt: now });
  });
  notifyAIChatSync({ type: 'tab_updated', tabId, threadId: tab.threadId, scopeKey: tab.scopeKey });
  return (await db.chatTabs.get(tabId)) as ChatTab;
}

export async function deleteChatTab(tabId: string, db: TaskPlannerDatabase = defaultDb): Promise<void> {
  const tab = await db.chatTabs.get(tabId);
  if (!tab) return;
  await db.transaction('rw', [db.chatTabs, db.chatThreads, db.chatMessages], async () => {
    await db.chatMessages.where('threadId').equals(tab.threadId).delete();
    await db.chatTabs.delete(tabId);
    await db.chatThreads.delete(tab.threadId);
    const remaining = ordinaryTabs(await listTabsByScope(tab.scopeKey, db));
    if (remaining.length === 0) {
      const now = new Date().toISOString();
      const id = generateId();
      const title = `${DEFAULT_CHAT_TITLE} #1`;
      // Closing the last tab must not produce a second active tab: two `active: true` rows in a
      // scope fail the app's own backup validator.
      const stillActive = (await listTabsByScope(tab.scopeKey, db)).some((row) => row.active);
      await db.chatThreads.add({
        id,
        scopeKey: `${tab.scopeKey}:chat:${id}`,
        ...threadScopeParts(tab.scopeKey),
        title,
        createdAt: now,
        updatedAt: now,
      });
      await db.chatTabs.add({
        id,
        threadId: id,
        scopeKey: tab.scopeKey,
        type: 'chat',
        title,
        order: 0,
        active: !stillActive,
        createdAt: now,
        updatedAt: now,
      });
    } else if (tab.active) {
      const nextTab = remaining[0];
      if (nextTab) await db.chatTabs.update(nextTab.id, { active: true });
    }
  });
}

export async function reorderChatTabs(
  _scopeKey: string,
  orderedTabIds: string[],
  db: TaskPlannerDatabase = defaultDb
): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction('rw', [db.chatTabs], async () => {
    for (let index = 0; index < orderedTabIds.length; index++) {
      const tabId = orderedTabIds[index];
      if (!tabId) continue;
      await db.chatTabs.update(tabId, { order: index, updatedAt: now });
    }
  });
}
