import {
  isNotificationPermissionGranted,
  sendDesktopNotification,
} from '../../utils/desktopNotification';
import { NotificationDeepLink } from '../../utils/notificationDeepLink';

export type AgentNoticeKind = 'done' | 'blocked' | 'needs-input';

export interface AgentNoticeSettings {
  enabled: boolean;
  agentEventsEnabled: boolean;
  requireInteraction: boolean;
}

export interface AgentNoticeContext {
  /** Shared across events so `(kind, taskId, agentId)` fires at most once. */
  seen: Set<string>;
  settings: AgentNoticeSettings;
}

export interface AgentNoticeInput {
  kind: AgentNoticeKind;
  taskId: string;
  agentId: string;
  agentName: string;
}

export function agentNoticeKey(kind: AgentNoticeKind, taskId: string, agentId: string): string {
  return `${kind}:${taskId}:${agentId}`;
}

/** Only newly-entered `needs-input` rows notify; pre-existing ones are ignored on mount. */
export function needsInputTransitions(
  previous: ReadonlySet<string> | null,
  rows: readonly { agentId: string; taskId: string; agentName: string; needsInput: boolean }[]
): AgentNoticeInput[] {
  if (previous === null) return [];
  return rows
    .filter((row) => row.needsInput && !previous.has(`${row.agentId}:${row.taskId}`))
    .map((row) => ({
      kind: 'needs-input' as const,
      taskId: row.taskId,
      agentId: row.agentId,
      agentName: row.agentName,
    }));
}

export function agentNoticePayload(input: AgentNoticeInput) {
  const key = agentNoticeKey(input.kind, input.taskId, input.agentId);
  const prefix = `${input.agentName} · ${input.taskId}`;
  const copy: Record<AgentNoticeKind, [string, string]> = {
    done: [`${prefix} hoàn thành`, 'Xem kết quả trong AI Office.'],
    blocked: [`${prefix} bị chặn`, 'Task cần được xử lý lại.'],
    'needs-input': [`${prefix} cần ý kiến`, 'Agent đang chờ chỉ đạo.'],
  };
  const [title, body] = copy[input.kind];
  return { title, body, tag: key, deeplink: NotificationDeepLink.aiPopout };
}

/**
 * OS notification for one meaningful agent event. Never called from the render loop;
 * dedupe and settings/focus checks live here so a retry cannot spam the user.
 */
export async function dispatchAgentNotice(
  context: AgentNoticeContext,
  input: AgentNoticeInput
): Promise<boolean> {
  const { seen, settings } = context;
  const key = agentNoticeKey(input.kind, input.taskId, input.agentId);
  if (seen.has(key) || !settings.enabled || !settings.agentEventsEnabled) return false;
  if (!(await isNotificationPermissionGranted())) return false;

  seen.add(key);
  try {
    const sent = await sendDesktopNotification({
      ...agentNoticePayload(input),
      requireInteraction: settings.requireInteraction,
    });
    if (!sent) seen.delete(key);
    return sent;
  } catch {
    seen.delete(key);
    return false;
  }
}
