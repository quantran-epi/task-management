import React, { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { IconButton, Segmented, Tooltip, useAntdToken } from '../components/ui';
import { MoonOutlined, SettingOutlined, SunOutlined } from '../components/ui/icon';
import { useThemeMode } from '../hooks/useThemeMode';
import { db as defaultDb, type TaskPlannerDatabase } from '../db';
import { chatWindowDb } from '../db/chatWindowDb';
import { AIChatDrawer, type ActiveScope } from '../components/ai/AIChatDrawer';
import { AISettingsDrawer } from '../components/ai/AISettingsDrawer';
import { AiOfficeView } from './AiOfficeView';
import {
  isTauriApp,
  isAiWindowAlwaysOnTop,
  setAiWindowAlwaysOnTop,
  closeCurrentAiPopoutWindow,
  AI_SCOPE_EVENT,
  AI_DRAFT_EVENT,
  type AIScopeParams,
  type AIDraftPayload,
} from '../utils/aiPopout';
import { isChatScopeType } from '../components/ai/runtime/turnOwner';
import { useAIChat } from '../context/AIChatContext';
import {
  DEVICE_POLICY_SETTINGS_KEY,
  devicePolicySchema,
  resolveEffectiveChatConfig,
  type TelegramDevicePolicy,
} from '../services/telegram/telegramDevicePolicy';

const AI_GEOMETRY_STORAGE_KEY = 'planner:ai_popout_geometry';

export interface AIPopoutViewProps {
  db?: TaskPlannerDatabase | undefined;
  standaloneChat?: boolean | undefined;
}

export const AIPopoutView: React.FC<AIPopoutViewProps> = ({ db, standaloneChat = false }) => {
  const activeDb = db ?? (standaloneChat ? chatWindowDb : defaultDb);
  const { token } = useAntdToken();
  const { mode, toggle } = useThemeMode();
  const { setPendingDraft } = useAIChat();
  const [pinned, setPinned] = useState<boolean>(true);
  const [isTauri] = useState<boolean>(() => isTauriApp());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panel, setPanel] = useState<'chat' | 'office'>('chat');
  // Live query: policy applied/revoked in settings propagates to chat without close/reopen.
  const policyRecord = useLiveQuery(
    () => activeDb.settings.get(DEVICE_POLICY_SETTINGS_KEY),
    [activeDb]
  );
  const parsed = devicePolicySchema.safeParse(policyRecord?.value);
  const devicePolicy: TelegramDevicePolicy | undefined = parsed.success ? parsed.data : undefined;
  const [activeScope, setActiveScope] = useState<ActiveScope>(() => {
    if (standaloneChat || typeof window === 'undefined') return { type: 'global' };
    const hash = window.location.hash || '';
    const matchType = hash.match(/[?&]scopeType=([^&]+)/);
    const matchId = hash.match(/[?&]scopeId=([^&]+)/);
    const matchTitle = hash.match(/[?&]scopeTitle=([^&]+)/);

    if (matchType && matchType[1]) {
      const raw = decodeURIComponent(matchType[1]);
      // The hash is user-editable and survives bookmarking; `as ChatScopeType` let anything in
      // (including `team`, which the drawer's send path refuses).
      if (!isChatScopeType(raw)) return { type: 'global' };
      const id = matchId && matchId[1] ? decodeURIComponent(matchId[1]) : undefined;
      const title = matchTitle && matchTitle[1] ? decodeURIComponent(matchTitle[1]) : undefined;
      return { type: raw, id, title };
    }
    return { type: 'global' };
  });

  const effectiveChat = resolveEffectiveChatConfig({ defaultModel: '' }, devicePolicy);
  // Standalone has no app-usage permission concept: no policy, no access state, no gate.
  const policyState = standaloneChat
    ? 'unmanaged'
    : effectiveChat.policyState === 'expired' ? 'blocked' : effectiveChat.policyState;

  // Tauri window listeners and geometry persistence
  useEffect(() => {
    if (standaloneChat) return undefined;
    let unlistenScope: (() => void) | undefined;
    let unlistenDraft: (() => void) | undefined;
    let unlistenMoved: (() => void) | undefined;
    let unlistenResized: (() => void) | undefined;

    // Seed the composer from an incoming draft (and its scope), never auto-send.
    const applyDraft = (payload: AIDraftPayload) => {
      if (typeof payload.text !== 'string' || !payload.text) return;
      setPendingDraft(payload.text);
      // Cross-window IPC payloads are as untrusted as the URL hash. A `team` scope arriving here
      // would be a coordinator-owned turn in a shell that refuses it only at send time.
      if (payload.scope && isChatScopeType(payload.scope.type)) {
        setActiveScope({
          type: payload.scope.type,
          id: payload.scope.id,
          title: payload.scope.title,
        });
      }
    };

    if (isTauri) {
      isAiWindowAlwaysOnTop().then((state) => setPinned(state));

      Promise.all([
        import('@tauri-apps/api/event'),
        import('@tauri-apps/api/webviewWindow'),
        import('@tauri-apps/api/window'),
      ]).then(([{ listen }, { getCurrentWebviewWindow }, { PhysicalPosition, PhysicalSize, currentMonitor }]) => {
        const win = getCurrentWebviewWindow();

        // Listen for scope changes emitted from main window
        listen<AIScopeParams>(AI_SCOPE_EVENT, (event) => {
          if (event.payload?.type) {
            if (!isChatScopeType(event.payload.type)) return;
            setActiveScope({
              type: event.payload.type,
              id: event.payload.id,
              title: event.payload.title,
            });
          }
        }).then((unsub) => {
          unlistenScope = unsub;
        });

        listen<AIDraftPayload>(AI_DRAFT_EVENT, (event) => {
          if (event.payload) applyDraft(event.payload);
        }).then((unsub) => {
          unlistenDraft = unsub;
        });

        // Unmaximize and restore window geometry
        win.unmaximize().catch(() => {});
        try {
          const raw = localStorage.getItem(AI_GEOMETRY_STORAGE_KEY);
          if (raw) {
            const saved = JSON.parse(raw);
            if (saved.width && saved.height) {
              const clampedW = Math.max(360, Math.min(saved.width, 560));
              const clampedH = Math.max(480, Math.min(saved.height, 800));
              win.setSize(new PhysicalSize(clampedW, clampedH)).catch(() => {});
            }
            if (typeof saved.x === 'number' && typeof saved.y === 'number') {
              currentMonitor().then((monitor) => {
                if (monitor) {
                  const monX = monitor.position.x;
                  const monY = monitor.position.y;
                  const monW = monitor.size.width;
                  const monH = monitor.size.height;
                  const clampedX = Math.max(monX, Math.min(saved.x, monX + monW - 100));
                  const clampedY = Math.max(monY, Math.min(saved.y, monY + monH - 100));
                  win.setPosition(new PhysicalPosition(clampedX, clampedY)).catch(() => {});
                }
              }).catch(() => {});
            }
            if (typeof saved.alwaysOnTop === 'boolean') {
              win.setAlwaysOnTop(saved.alwaysOnTop).catch(() => {});
              setPinned(saved.alwaysOnTop);
            }
          } else {
            win.setSize(new PhysicalSize(440, 680)).catch(() => {});
          }
        } catch {}

        // Track and persist geometry
        const persistGeometry = async () => {
          try {
            const pos = await win.outerPosition();
            const size = await win.outerSize();
            const aot = await win.isAlwaysOnTop();
            localStorage.setItem(
              AI_GEOMETRY_STORAGE_KEY,
              JSON.stringify({
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                alwaysOnTop: aot,
              })
            );
          } catch {}
        };

        win.onMoved(() => {
          void persistGeometry();
        }).then((unsub) => {
          unlistenMoved = unsub;
        });

        win.onResized(() => {
          void persistGeometry();
        }).then((unsub) => {
          unlistenResized = unsub;
        });
      });
    } else {
      // Browser popup: same-origin postMessage from the main window.
      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        const data = event.data as { type?: string } & Partial<AIDraftPayload>;
        if (data?.type !== AI_DRAFT_EVENT) return;
        applyDraft(data.scope ? { text: data.text ?? '', scope: data.scope } : { text: data.text ?? '' });
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }

    return () => {
      if (unlistenScope) unlistenScope();
      if (unlistenDraft) unlistenDraft();
      if (unlistenMoved) unlistenMoved();
      if (unlistenResized) unlistenResized();
    };
  }, [isTauri, setPendingDraft, standaloneChat]);

  const handleTogglePin = async () => {
    const next = !pinned;
    setPinned(next);
    if (isTauri) {
      await setAiWindowAlwaysOnTop(next);
      try {
        const raw = localStorage.getItem(AI_GEOMETRY_STORAGE_KEY);
        const existing = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          AI_GEOMETRY_STORAGE_KEY,
          JSON.stringify({ ...existing, alwaysOnTop: next })
        );
      } catch {}
    }
  };

  const handleClose = () => {
    void closeCurrentAiPopoutWindow();
  };

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        backgroundColor: token.colorBgContainer,
        color: token.colorText,
        fontFamily: token.fontFamily || "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <style>{`
        * {
          font-family: ${token.fontFamily || "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"} !important;
        }
      `}</style>
      {standaloneChat ? (
        <div
          data-testid="chat-standalone-panel-switch"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--gap-8)',
            height: 34,
            padding: '0 10px',
            boxSizing: 'border-box',
            flexShrink: 0,
            background: 'var(--bg-elev, #f7f8fa)',
            borderBottom: '1px solid var(--border, #e9eaee)',
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' }}>
            <Segmented
              aria-label="Chọn bảng điều khiển AI"
              name="chat-standalone-panel"
              value={panel}
              onChange={(value) => setPanel(value as 'chat' | 'office')}
              style={{ width: 'min(100%, 320px)', minWidth: 0 }}
              options={[
                {
                  label: <span data-testid="chat-standalone-panel-chat">AI Chat</span>,
                  value: 'chat',
                },
                {
                  label: <span data-testid="chat-standalone-panel-office">Văn phòng AI</span>,
                  value: 'office',
                },
              ]}
            />
          </div>
          {panel === 'office' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-4)', flexShrink: 0 }}>
              <Tooltip title={mode === 'dark' ? 'Giao diện: Sáng' : 'Giao diện: Tối'}>
                <IconButton
                  type="text"
                  size="small"
                  icon={mode === 'dark' ? <SunOutlined /> : <MoonOutlined />}
                  onClick={toggle}
                  aria-label="Chuyển đổi giao diện sáng/tối (Văn phòng AI)"
                  data-testid="chat-standalone-office-theme-toggle"
                  style={{ width: 28, height: 28, minWidth: 28, padding: 0, borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                />
              </Tooltip>
              <Tooltip title="AI settings">
                <IconButton
                  type="text"
                  icon={<SettingOutlined />}
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Mở Cài đặt AI (Văn phòng AI)"
                  data-testid="chat-standalone-office-settings"
                  style={{ width: 28, height: 28, minWidth: 28, padding: 0, borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                />
              </Tooltip>
            </div>
          )}
        </div>
      ) : null}
      <div style={{ display: panel === 'office' && standaloneChat ? 'none' : 'flex', flex: 1, minHeight: 0 }}>
        <AIChatDrawer
          open={true}
          onClose={standaloneChat ? () => undefined : handleClose}
          isPinned={standaloneChat ? false : pinned}
          onTogglePin={standaloneChat ? undefined : handleTogglePin}
          activeScope={activeScope}
          isPopoutWindow={true}
          isStandaloneChat={standaloneChat}
          devicePolicy={standaloneChat ? undefined : devicePolicy}
          policyState={policyState}
          onOpenSettings={standaloneChat ? () => setSettingsOpen(true) : undefined}
          db={activeDb}
        />
      </div>
      {standaloneChat && panel === 'office' && (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <AiOfficeView db={activeDb} />
        </div>
      )}
      <AISettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} db={activeDb} standalone={standaloneChat} />
    </div>
  );
};
