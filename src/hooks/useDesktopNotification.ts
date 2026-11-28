import { useEffect, useRef, useCallback } from 'react';
import { APP_NAME } from '../constants/app';
import {
  sendDesktopNotification,
  isTauriEnvironment,
  isNotificationPermissionGranted,
} from '../utils/desktopNotification';
import {
  type NotificationState,
  type AlertCategory,
  DEFAULT_NOTIFICATION_SETTINGS,
} from '../types/notifications';
import {
  deeplinkForAlert,
  NotificationDeepLink,
} from '../utils/notificationDeepLink';

export const SESSION_NOTIFICATION_SHOWN_KEY = 'desktop_notification_shown';

export interface UseDesktopNotificationOptions {
  notifications: NotificationState;
  /** Kept for caller compatibility; desktop dispatch now reads the shared snapshot. */
  db?: unknown;
}

function isCategoryEnabled(category: AlertCategory, notifications: NotificationState): boolean {
  const categories = notifications.enabledCategories ?? DEFAULT_NOTIFICATION_SETTINGS.enabledCategories;
  switch (category) {
    case 'reminder':
      return categories.reminders;
    case 'overdue':
      return categories.overdue;
    case 'overload':
      return categories.overload;
    case 'due-soon':
      return categories.dueSoon;
    case 'stale':
      return categories.stale;
    default:
      return true;
  }
}

/**
 * Triggers browser desktop notifications (D-09, D-12, D-18, D-19, NOTIF-07, NOTIF-08).
 * 1. Startup summary: aggregated counts on initial load, throttled once per session via sessionStorage (T-12-07, T-12-08).
 * 2. Real-time alert dispatch: dispatches discrete alerts for reminders and newly active alerts across all categories.
 * Deduplicates dispatched alerts using notifiedAlertIdsRef to avoid notification storms.
 */
export function useDesktopNotification({
  notifications,
}: UseDesktopNotificationOptions): void {
  const notifiedAlertIdsRef = useRef<Set<string>>(new Set());
  const initialLoadHandledRef = useRef(false);

  const checkAndDispatchAlerts = useCallback(async () => {
    if (typeof window === 'undefined') {
      return;
    }

    if (!isTauriEnvironment() && !('Notification' in window)) {
      return;
    }

    if (notifications.desktopNotificationEnabled === false || notifications.isLoading) {
      return;
    }

    const permissionGranted = await isNotificationPermissionGranted();
    if (!permissionGranted) {
      return;
    }

    // 1. Startup summary: check once on initial active load
    if (!initialLoadHandledRef.current) {
      initialLoadHandledRef.current = true;

      let alreadyShown = false;
      try {
        alreadyShown = sessionStorage.getItem(SESSION_NOTIFICATION_SHOWN_KEY) === 'true';
      } catch {
        // sessionStorage may be restricted in private/sandboxed contexts
      }

      if (!alreadyShown && notifications.activeCount > 0) {
        const overdue = notifications.categoryCounts.overdue;
        const overload = notifications.categoryCounts.overload;
        const stale = notifications.categoryCounts.stale;
        const reminders =
          notifications.categoryCounts.reminder + notifications.categoryCounts['due-soon'];
        const totalPending = reminders + stale;

        const summaryText = `Bạn có ${overdue} việc quá hạn, ${overload} ngày quá tải, và ${totalPending} việc cần xử lý.`;

        sendDesktopNotification({
          title: APP_NAME,
          body: summaryText,
          requireInteraction: notifications.requireInteractionEnabled ?? true,
          deeplink: NotificationDeepLink.dashboard,
        });

        try {
          sessionStorage.setItem(SESSION_NOTIFICATION_SHOWN_KEY, 'true');
        } catch {
          // ignore
        }

        // Seed notifiedAlertIdsRef with existing non-reminder items to prevent spamming
        // OS notifications for all backlog tasks on startup summary
        for (const item of notifications.items) {
          if (item.category !== 'reminder') {
            notifiedAlertIdsRef.current.add(item.id);
          }
        }
      }
    }

    // 2. Real-time alert dispatch across all enabled categories
    for (const item of notifications.items) {
      if (!isCategoryEnabled(item.category, notifications)) {
        continue;
      }

      if (notifiedAlertIdsRef.current.has(item.id)) {
        continue;
      }

      const title =
        item.category === 'reminder'
          ? item.title
          : `[${item.tagLabel || 'Cảnh báo'}] ${item.title}`;
      const body = item.subtitle || item.tagLabel || `Thông báo từ ${APP_NAME}`;

      sendDesktopNotification({
        title,
        body,
        tag: item.id,
        requireInteraction: notifications.requireInteractionEnabled ?? true,
        deeplink: deeplinkForAlert(item),
      });

      notifiedAlertIdsRef.current.add(item.id);
    }
  }, [notifications]);

  // Snapshot identity changes on alert/settings/clock updates; no 10s polling.
  useEffect(() => {
    void checkAndDispatchAlerts();
  }, [checkAndDispatchAlerts]);
}
