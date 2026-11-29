import { Tooltip } from '../../components/ui';
import { MinusOutlined, DatabaseOutlined, AppstoreOutlined } from '../../components/ui/icon';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import { useLayoutStore } from '../store/layoutStore';
import {
  JetBrainsProjectIcon,
  JetBrainsDocsIcon,
  JetBrainsSystemsIcon,
  JetBrainsRemoteGitIcon,
  JetBrainsOfficeIcon,
  JetBrainsStaffIcon,
} from '../../components/icons/JetBrainsIcons';
import { CRExplorer } from './CRExplorer';
import { DocsExplorer } from './DocsExplorer';
import { RemoteGitExplorer } from './RemoteGitExplorer';
import { DatabaseExplorer } from './DatabaseExplorer';
import { SystemsExplorer } from './SystemsExplorer';
import { AiStaffExplorer } from './AiStaffExplorer';
import { AiOfficeExplorer } from './AiOfficeExplorer';

export interface LeftToolWindowProps {
  db?: TaskPlannerDatabase | undefined;
  onSelectChangeRequest?: ((changeRequestId: string | null) => void) | undefined;
}

export function LeftToolWindow({
  db = defaultDb,
  onSelectChangeRequest,
}: LeftToolWindowProps) {
  const leftActiveId = useLayoutStore((s) => s.leftActiveId);
  const toggleToolWindow = useLayoutStore((s) => s.toggleToolWindow);
  const openTab = useLayoutStore((s) => s.openTab);

  const isSystems = leftActiveId === 'systems';
  const isDocs = leftActiveId === 'docs';
  const isRemoteExplorer = leftActiveId === 'remote_explorer';
  const isDatabaseExplorer = leftActiveId === 'database_explorer';
  const isAiStaff = leftActiveId === 'ai_staff';
  const isAiOffice = leftActiveId === 'ai_office';

  const title = isSystems
    ? 'Systems Explorer'
    : isRemoteExplorer
    ? 'Remote Git Explorer'
    : isDatabaseExplorer
    ? 'Database Explorer'
    : isDocs
    ? 'Docs Explorer'
    : isAiStaff
    ? 'AI Staff'
    : isAiOffice
    ? 'AI Office'
    : 'CR Explorer';

  const icon = isSystems ? (
    <JetBrainsSystemsIcon size={15} />
  ) : isRemoteExplorer ? (
    <JetBrainsRemoteGitIcon size={15} />
  ) : isDatabaseExplorer ? (
    <DatabaseOutlined style={{ fontSize: 15, color: 'var(--accent, #3871e1)' }} />
  ) : isDocs ? (
    <JetBrainsDocsIcon size={15} />
  ) : isAiStaff ? (
    <JetBrainsStaffIcon size={15} />
  ) : isAiOffice ? (
    <JetBrainsOfficeIcon size={15} />
  ) : (
    <JetBrainsProjectIcon size={15} />
  );

  return (
    <div
      className="workbench-toolwindow-left"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
        background: 'var(--bg-island)',
        overflow: 'hidden',
      }}
    >
      {/* Tool Window Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: 34,
          padding: '0 12px',
          borderBottom: '1px solid var(--border, #e9eaee)',
          background: 'var(--bg-elev, #f7f8fa)',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-7)' }}>
          {icon}
          <span
            style={{
              fontWeight: 600,
              fontSize: 'var(--font-size-ui, 13px)',
              letterSpacing: '0.01em',
              color: 'var(--fg-strong, #000000)',
            }}
          >
            {title}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-4)' }}>
          {isAiStaff && (
            <Tooltip title="Mở AI Office 3D">
              <button
                type="button"
                onClick={() => openTab({ id: 'ai_office_game', title: 'AI Office 3D', viewType: 'ai_office_game' })}
                aria-label="Mở AI Office 3D"
                style={{ background: 'transparent', border: 'none', padding: 3, borderRadius: 3, cursor: 'pointer', color: 'var(--fg-muted, #6c707e)' }}
              >
                <AppstoreOutlined style={{ fontSize: 'var(--font-size-small)' }} />
              </button>
            </Tooltip>
          )}
          <Tooltip title={`Collapse ${title}`}>
            <button
              type="button"
              onClick={() => toggleToolWindow('left', leftActiveId || 'cr_explorer')}
              aria-label="Collapse tool window"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 3,
                borderRadius: 3,
                cursor: 'pointer',
                color: 'var(--fg-muted, #6c707e)',
              }}
            >
              <MinusOutlined style={{ fontSize: 'var(--font-size-small)' }} />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Explorer Content Body */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {isSystems ? (
          <SystemsExplorer db={db} />
        ) : isRemoteExplorer ? (
          <RemoteGitExplorer db={db} />
        ) : isDatabaseExplorer ? (
          <DatabaseExplorer db={db} />
        ) : isDocs ? (
          <DocsExplorer db={db} />
        ) : isAiStaff ? (
          <AiStaffExplorer db={db} />
        ) : isAiOffice ? (
          <AiOfficeExplorer db={db} />
        ) : (
          <CRExplorer db={db} onSelectChangeRequest={onSelectChangeRequest} />
        )}
      </div>
    </div>
  );
}
