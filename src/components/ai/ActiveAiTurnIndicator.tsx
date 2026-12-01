import React, { useEffect, useState } from 'react';
import { Badge, Button, Dropdown, Popconfirm, Tooltip, Typography, useAntdToken, useTaskMateModal } from '../ui';
import type { MenuProps } from 'antd';
import { SyncOutlined, StopOutlined, CloseCircleOutlined, TeamOutlined } from '../ui/icon';
import { aiTurnManager, useActiveAiTurns, type ActiveAiTurn } from '../../services/ai/aiTurnManager';
import { abortAllChatTurns } from './runtime/conversationRuntimeRegistry';
import { formatElapsedTicker } from '../../utils/time';
import { useAIChat, type ActiveScope } from '../../context/AIChatContext';
import { useLayoutStore } from '../../workbench/store/layoutStore';
import { getTeam } from '../../db/repositories/aiTeamRepo';
import { threadScopeParts } from '../../db/repositories/chatTabRepo';

/**
 * Rebuild the chat scope a turn actually ran in. `turn.scopeKey` is a key
 * (`task:<id>`, `global`, ...), not an entity id — passing it as `id` with a
 * hardcoded `type: 'global'` used to point the drawer at a different scope
 * and hide the running conversation.
 */
function scopeFromTurnKey(scopeKey: string, title: string): ActiveScope {
  const { scopeType, entityId } = threadScopeParts(scopeKey);
  return entityId ? { type: scopeType, id: entityId, title } : { type: scopeType };
}

export interface ActiveAiTurnIndicatorProps {
  compact?: boolean;
}

export const ActiveAiTurnIndicator: React.FC<ActiveAiTurnIndicatorProps> = ({ compact = false }) => {
  const { token } = useAntdToken();
  const { modal, contextHolder } = useTaskMateModal();
  const activeTurns = useActiveAiTurns();
  const { openChat, openChatAtTab } = useAIChat();

  // Tick elapsed time every second while at least one turn is active
  const [, setTick] = useState(0);
  useEffect(() => {
    if (activeTurns.length === 0) return undefined;
    const interval = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [activeTurns.length]);

  if (!activeTurns || activeTurns.length === 0) {
    return null;
  }

  const handleOpenChat = (turn?: ActiveAiTurn) => {
    // If turn belongs to a team run, open/focus the team workspace tab instead of right ai_chat drawer
    const isTeam = turn?.id.startsWith('team:') || turn?.scopeKey?.startsWith('team:');
    if (isTeam) {
      const teamId = (turn?.scopeKey ?? turn?.id ?? '').replace(/^team:/, '').split(':')[0];
      if (teamId) {
        const focusTeamTab = (groupName: string) => {
          const { openTab } = useLayoutStore.getState();
          const tabId = `team_workspace:${teamId}`;
          // Always go through openTab so an existing tab whose title was set from an
          // individual agent turn is corrected to the chat group's name. openTab also
          // focuses the tab (sets activeTabId), covering both create and focus paths.
          openTab({
            id: tabId,
            title: groupName,
            viewType: 'team_workspace',
            closable: true,
            params: { teamId },
          });
        };

        // The chat group's name is authoritative on the AiTeam row. A turn's `title`
        // may be an individual agent's name (agent turns) and must never label the tab.
        const existingTabTitle = useLayoutStore
          .getState()
          .openTabs.find((t) => t.id === `team_workspace:${teamId}`)?.title;
        const fallbackTitle = existingTabTitle && existingTabTitle !== turn?.title
          ? existingTabTitle
          : 'Nhóm AI';
        void getTeam(teamId)
          .then((team) => focusTeamTab(team?.name || fallbackTitle))
          .catch(() => focusTeamTab(fallbackTitle));
        return;
      }
    }

    try {
      // In IntelliJ Workbench, ensure right tool window is open with ai_chat
      const setToolWindowActive = useLayoutStore.getState().setToolWindowActive;
      if (typeof setToolWindowActive === 'function') {
        setToolWindowActive('right', 'ai_chat');
      }
    } catch {}

    if (turn?.scopeKey) {
      const scope = scopeFromTurnKey(turn.scopeKey, turn.title);
      // A drawer turn's id IS its chat tab id. Focus that exact tab so a scope with several
      // tabs lands on the running conversation and leaves every other session untouched.
      const tabId = turn.meta?.tabId ?? turn.id;
      openChatAtTab(scope, tabId);
    } else {
      openChat();
    }
  };

  const getElapsedSeconds = (startedAt: number) => {
    return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  };

  // Single active turn capsule
  if (activeTurns.length === 1) {
    const turn = activeTurns[0]!;
    const elapsedSec = getElapsedSeconds(turn.startedAt);
    const statusText = turn.streamingStatusLabel || 'Đang phản hồi...';
    // D-14: a team run registers one turn whose id carries the `team:` prefix.
    const isTeamRun = turn.id.startsWith('team:');

    const stopButton = (
      <Button
        type="text"
        size="small"
        data-testid="abort-ai-turn-btn"
        icon={<StopOutlined style={{ fontSize: compact ? 11 : 13, color: token.colorError }} />}
        onClick={(e) => {
          e.stopPropagation();
          if (!isTeamRun) aiTurnManager.abortTurn(turn.id);
        }}
        aria-label="Dừng tiến trình AI"
        style={{
          minWidth: compact ? 18 : 22,
          minHeight: compact ? 18 : 22,
          width: compact ? 18 : 22,
          height: compact ? 18 : 22,
          padding: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      />
    );

    return (
      <div
        data-testid="active-ai-turn-capsule"
        {...(isTeamRun ? { 'data-team-run': 'true' } : {})}
        onClick={() => handleOpenChat(turn)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: compact ? 6 : 8,
          padding: compact ? '1px 8px' : '2px 10px',
          background: token.colorFillAlter,
          borderRadius: compact ? 12 : 16,
          border: `1px solid ${token.colorBorderSecondary}`,
          height: compact ? 20 : 32,
          boxSizing: 'border-box',
          cursor: 'pointer',
        }}
        title="Nhấn để mở AI Chat"
      >
        {isTeamRun ? (
          <span data-testid="team-run-capsule" style={{ display: 'inline-flex' }}>
            <TeamOutlined
              style={{
                fontSize: compact ? 11 : 13,
                color: token.colorPrimary,
                flexShrink: 0,
              }}
            />
          </span>
        ) : (
          <SyncOutlined
            spin
            data-testid="ai-turn-spinner"
            style={{
              fontSize: compact ? 11 : 13,
              color: token.colorPrimary,
              flexShrink: 0,
            }}
          />
        )}

        <div style={{ display: 'inline-flex', flexDirection: 'column', maxWidth: compact ? 130 : 160 }}>
          <Tooltip title={`${turn.title} (${statusText})`}>
            <Typography.Text
              ellipsis
              style={{
                fontSize: compact ? 11.5 : 13,
                fontWeight: 500,
                lineHeight: compact ? '14px' : 1.2,
                color: token.colorText,
              }}
            >
              {turn.title}
            </Typography.Text>
          </Tooltip>
        </div>

        <Typography.Text
          data-testid="ai-turn-elapsed"
          style={{
            fontVariantNumeric: 'tabular-nums',
            fontSize: compact ? 11.5 : 13,
            fontWeight: 600,
            color: token.colorPrimary,
            lineHeight: compact ? '14px' : 1.2,
          }}
        >
          {formatElapsedTicker(elapsedSec)}
        </Typography.Text>

        <Tooltip title="Dừng tiến trình AI">
          {isTeamRun ? (
            <Popconfirm
              title="Dừng toàn bộ nhóm?"
              description="Lead và mọi nhân viên đang chạy sẽ dừng ngay. Việc đã làm được giữ nguyên trong transcript."
              okText="Dừng nhóm"
              cancelText="Giữ chạy"
              okButtonProps={{ danger: true }}
              onConfirm={() => aiTurnManager.abortTurn(turn.id)}
            >
              {stopButton}
            </Popconfirm>
          ) : (
            stopButton
          )}
        </Tooltip>
      </div>
    );
  }

  // Multi-turn dropdown menu
  const menuItems: MenuProps['items'] = [
    ...activeTurns.map((turn) => {
      const elapsedSec = getElapsedSeconds(turn.startedAt);
      const statusText = turn.streamingStatusLabel || 'Đang xử lý';

      return {
        key: turn.id,
        label: (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--gap-12)',
              minWidth: 260,
              padding: '4px 0',
            }}
            onClick={() => handleOpenChat(turn)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-8)', minWidth: 0, flex: 1 }}>
              <SyncOutlined spin style={{ fontSize: 'var(--font-size-small)', color: token.colorPrimary }} />
              <div style={{ minWidth: 0 }}>
                <Typography.Text strong ellipsis style={{ fontSize: 'var(--font-size-small)', display: 'block' }}>
                  {turn.title}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 'var(--font-size-xs)' }}>
                  {statusText}
                </Typography.Text>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-8)', flexShrink: 0 }}>
              <Typography.Text
                style={{
                  fontVariantNumeric: 'tabular-nums',
                  fontSize: 'var(--font-size-small)',
                  fontWeight: 600,
                  color: token.colorPrimary,
                }}
              >
                {formatElapsedTicker(elapsedSec)}
              </Typography.Text>
              <Tooltip title="Dừng tiến trình này">
                <Button
                  type="text"
                  size="small"
                  danger
                  icon={<StopOutlined style={{ fontSize: 'var(--font-size-small)' }} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    aiTurnManager.abortTurn(turn.id);
                  }}
                  aria-label={`Dừng tiến trình ${turn.title}`}
                />
              </Tooltip>
            </div>
          </div>
        ),
      };
    }),
    {
      type: 'divider',
    },
    {
      key: 'abort-all',
      danger: true,
      // Item-level onClick so Enter/Space activate it (a div inside the label is mouse-only).
      onClick: () =>
        modal.confirm({
          title: 'Dừng tất cả tiến trình AI?',
          content:
            'Mọi lượt đang chạy hoặc đang xếp hàng (drawer, game chat, nhóm) sẽ dừng ngay. Việc đã làm được giữ nguyên trong transcript.',
          okText: 'Dừng tất cả',
          okButtonProps: { danger: true },
          cancelText: 'Giữ chạy',
          onOk: () => {
            // Two owners, both required (E-M1):
            // - registry: drawer tabs, game modal, useChatTurn conversations.
            // - aiTurnManager: team runs (teamRunRegistry creates its own engine per agent and
            //   does not register a conversation) plus the drawer's indicator rows.
            // Dropping either call silently skips a surface. When team turns move into the
            // registry (Task 2, out of this wave) the manager call becomes redundant only then.
            //
            // Why both are needed, in terms of the owner map (`runtime/turnOwner.ts`):
            // `useChatTurn` only registers with `aiTurnManager` when `background === true`
            // (`useChatTurn.ts` register call), so a drawer's FOREGROUND turn is absent from the
            // manager; meanwhile the manager holds team turns that `abortAllChatTurns` cannot
            // reach, because team runs use their own `TeamRunRegistry`. Dropping either side
            // leaves one set running. Pinned by `tests/ai/turnOwner.structure.test.ts` (c1).
            abortAllChatTurns('user-stop');
            aiTurnManager.abortAll();
          },
        }),
      label: (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-8)', justifyContent: 'center', padding: '2px 0' }}>
          <CloseCircleOutlined />
          <span>Dừng tất cả tiến trình AI</span>
        </div>
      ),
    },
  ];

  return (
    <>
      {contextHolder}
    <Dropdown menu={{ items: menuItems }} placement="topRight" trigger={['click']}>
      <div
        data-testid="active-ai-turns-multi-capsule"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: compact ? 6 : 8,
          padding: compact ? '1px 8px' : '2px 10px',
          background: token.colorFillAlter,
          borderRadius: compact ? 12 : 16,
          border: `1px solid ${token.colorBorderSecondary}`,
          height: compact ? 20 : 32,
          boxSizing: 'border-box',
          cursor: 'pointer',
        }}
      >
        <Badge
          count={activeTurns.length}
          size="small"
          style={{
            backgroundColor: token.colorPrimary,
            boxShadow: 'none',
          }}
        />
        <Typography.Text
          style={{
            fontSize: compact ? 11.5 : 13,
            fontWeight: 500,
            lineHeight: compact ? '14px' : 1.2,
          }}
        >
          {activeTurns.length} tiến trình AI
        </Typography.Text>
        <SyncOutlined spin style={{ fontSize: compact ? 10 : 12, color: token.colorPrimary }} />
      </div>
    </Dropdown>
    </>
  );
};

export default ActiveAiTurnIndicator;
