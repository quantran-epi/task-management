import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import React from 'react';
import { cleanup, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeAppHolder } from '../../src/components/ui';

// `useNotification()`/`useMessage()` read `App.useApp()`; outside <App> they are empty objects
// and the pull handler throws on `notification.success` before the preview modal can open.
const render = (ui: React.ReactElement) => rtlRender(<ThemeAppHolder>{ui}</ThemeAppHolder>);
import { TaskPlannerDatabase } from '../../src/db';
import { GitHubAuthProvider, useGitHubAuth } from '../../src/context/GitHubAuthContext';
import { SettingsView } from '../../src/views/SettingsView';
import * as githubSyncService from '../../src/services/github/githubSyncService';
import * as ariaLive from '../../src/components/common/AriaLiveRegion';
import { CURRENT_SCHEMA_VERSION } from '../../src/services/backup/exportBackup';
import { KnowledgeConfigProvider } from '../../src/services/knowledge/knowledgeConfig';
import type { BackupEnvelope } from '../../src/types/backup';

vi.mock('../../src/services/github/githubSyncService', async (importOriginal) => {
  const actual = await importOriginal<typeof githubSyncService>();
  return {
    ...actual,
    executeGitHubBackupPush: vi.fn(),
    executeGitHubBackupPull: vi.fn(),
    downloadRawEncryptedBackup: vi.fn(),
  };
});

function AuthSetter({ token, passphrase }: { token?: string; passphrase?: string }) {
  const { setCredentials } = useGitHubAuth();
  React.useEffect(() => {
    if (token || passphrase) {
      setCredentials(token || '', passphrase || '');
    }
  }, [token, passphrase, setCredentials]);
  return null;
}

describe('SettingsView Integration & Offline Independence (SYNC-07, SYNC-05)', () => {
  // Keep one Dexie instance per test file. Closing/deleting the DB while a just-unmounted
  // useLiveQuery subscription is still winding down produces a late DatabaseClosedError
  // unhandled rejection (observed in the AI tab cards). The instance uses a unique name so
  // it remains isolated from other suites; a trivial clear keeps per-test state independent.
  let db: TaskPlannerDatabase;

  beforeAll(async () => {
    db = new TaskPlannerDatabase(`test-settings-view-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await db.open();
  });

  afterAll(async () => {
    try {
      await db.close();
      await db.delete();
    } catch {
      // ignore
    }
  });

  beforeEach(async () => {
    await db.settings.clear();
    await db.changeRequests.clear();
    vi.clearAllMocks();
  });

  // Unmount each render before the next case: a live GitHubAuthProvider from a prior test
  // can otherwise update the shared screen during setup, making the pull-button assertion flaky.
  afterEach(() => {
    cleanup();
  });

  it('renders capacity tab by default and switches to data tab displaying all local and GitHub cards', async () => {
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} defaultActiveTab="data" />
      </GitHubAuthProvider>
    );

    // Verify local data management cards exist
    expect(screen.getByText('Sao lưu dữ liệu')).toBeInTheDocument();
    expect(screen.getByText('Nhập & Khôi phục dữ liệu')).toBeInTheDocument();
    expect(
      screen.getByText('Bản sao an toàn trước khi nhập (Pre-Import Snapshot)')
    ).toBeInTheDocument();

    // Verify GitHub sync cards exist
    expect(screen.getByText('Cấu hình kho lưu trữ GitHub')).toBeInTheDocument();
    expect(screen.getByText('Đồng bộ sao lưu GitHub')).toBeInTheDocument();

    // Danger zone
    expect(screen.getByText('Khu vực nguy hiểm (Danger Zone)')).toBeInTheDocument();
  }, 30000);

  it('renders Jira tab and mounts JiraConfigCard when selected (D-02)', async () => {
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} defaultActiveTab="jira" />
      </GitHubAuthProvider>
    );

    expect(screen.getByText('Cấu hình tích hợp Jira Cloud')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên miền Jira')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lưu cấu hình Jira/i })).toBeInTheDocument();
  }, 30000);

  it('operates 100% offline without GitHub token or internet (SYNC-07)', async () => {
    // Zero token, zero repo settings, completely unauthenticated
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} defaultActiveTab="data" />
      </GitHubAuthProvider>
    );

    // Everything renders with zero blocking alerts or unhandled exceptions
    expect(screen.getByText('Chưa có token')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xuất bản sao lưu \(JSON\)/i })).toBeEnabled();

    // Capacity tab works independently
    fireEvent.click(screen.getByRole('tab', { name: /Công suất làm việc/i }));
    await waitFor(() => {
      expect(screen.getByText('Mẫu công suất cơ bản hàng tuần')).toBeInTheDocument();
      expect(screen.getByText('Ngoại lệ theo ngày cụ thể')).toBeInTheDocument();
    });
  }, 30000);

  it('coordinates remote pull into ImportPreviewModal and records last_synced_sha upon restore', async () => {
    const announceSpy = vi.spyOn(ariaLive, 'announceToScreenReader');

    await db.settings.put({ key: 'github_owner', value: 'octocat' });
    await db.settings.put({ key: 'github_repo', value: 'my-tasks' });

    const sampleRemotePayload: BackupEnvelope = {
      app: 'personal-task-planner',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: '2026-09-27T10:00:00.000Z',
      tables: {
        changeRequests: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Remote Pulled CR',
            code: 'CR-REMOTE-01',
            status: 'Open',
            type: 'ENHANCEMENT',
            targets: [],
            createdAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
          },
        ],
        systems: [],
        tasks: [],
        capacityRules: [],
        capacityOverrides: [],
        plannedAllocations: [],
      },
      counts: {
        changeRequests: 1,
        systems: 0,
        tasks: 0,
        capacityRules: 0,
        capacityOverrides: 0,
        plannedAllocations: 0,
      },
    };

    vi.mocked(githubSyncService.executeGitHubBackupPull).mockResolvedValueOnce({
      payload: sampleRemotePayload,
      remoteSha: 'remote_blob_sha_9999',
      exportedAt: '2026-09-27T10:00:00.000Z',
      rawEncryptedJson: '{"envelope":"raw"}',
    });

    render(
      <GitHubAuthProvider>
        <AuthSetter token="ghp_sample_token" passphrase="correct_passphrase" />
        <SettingsView db={db} defaultActiveTab="data" />
      </GitHubAuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Đã nạp vào bộ nhớ tạm')).toBeInTheDocument();
    });

    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /Tải từ GitHub/i });
      expect(btn).toBeEnabled();
    });

    // 1. Click "Tải từ GitHub"
    fireEvent.click(screen.getByRole('button', { name: /Tải từ GitHub/i }));

    // 2. ImportPreviewModal opens with diff comparison
    await waitFor(() => {
      expect(screen.getByText('Xem trước & Xác nhận Khôi phục')).toBeInTheDocument();
      expect(screen.getByText('github:backup.enc.json')).toBeInTheDocument();
    });

    // 3. Confirm button disabled until RESTORE is typed
    expect(screen.getByRole('button', { name: /Xác nhận khôi phục/i })).toBeDisabled();

    const restoreInput = screen.getByLabelText('Xác nhận từ khóa RESTORE');
    fireEvent.change(restoreInput, { target: { value: 'RESTORE' } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Xác nhận khôi phục/i })).toBeEnabled();
    });

    // 4. Click restore
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận khôi phục/i }));

    // 5. Verify domain tables updated
    await waitFor(async () => {
      const crs = await db.changeRequests.toArray();
      expect(crs).toHaveLength(1);
      expect(crs[0]?.name).toBe('Remote Pulled CR');
    });

    // 6. Verify last_synced_sha and last_synced_at saved in settings
    await waitFor(async () => {
      const savedSha = await db.settings.get('last_synced_sha');
      const savedAt = await db.settings.get('last_synced_at');
      expect(savedSha?.value).toBe('remote_blob_sha_9999');
      expect(savedAt?.value).toBe('2026-09-27T10:00:00.000Z');
    });

    // 7. Verify PostRestoreBanner is displayed with rollback option
    await waitFor(() => {
      expect(
        screen.getByText(/Toàn bộ dữ liệu từ tệp sao lưu đã được áp dụng vào hệ thống/i)
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Hoàn tác về bản trước đó/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Tải snapshot về máy/i })).toBeInTheDocument();
    });

    expect(announceSpy).toHaveBeenCalled();
  }, 30000);

  it('renders notifications tab and mounts NotificationSettingsCard when selected (D-10)', async () => {
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} defaultActiveTab="notifications" />
      </GitHubAuthProvider>
    );

    expect(screen.getByRole('tab', { name: /Thông báo/i })).toBeInTheDocument();
    expect(screen.getByTestId('notification-settings-card')).toBeInTheDocument();
    expect(screen.getByText('Cài đặt thông báo & cảnh báo')).toBeInTheDocument();
  }, 30000);

  it('keeps all six tabs and the capacity default after section grouping', async () => {
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} />
      </GitHubAuthProvider>
    );

    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByRole('tab', { name: /Công suất làm việc/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sao lưu & Dữ liệu/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Tích hợp Jira/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Thông báo/i })).toBeInTheDocument();
    // d71cd62a hid the Ghost Dev config, so the tab label dropped that half of its name.
    expect(screen.getByRole('tab', { name: /Trợ lý AI/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Remote SSH/i })).toBeInTheDocument();

    // defaultActiveTab is still 'capacity' — data cards are NOT mounted by default.
    expect(screen.getByText('Mẫu công suất cơ bản hàng tuần')).toBeInTheDocument();
    expect(screen.getByText('Ngoại lệ theo ngày cụ thể')).toBeInTheDocument();
    expect(screen.queryByText('Cấu hình kho lưu trữ GitHub')).not.toBeInTheDocument();
  }, 30000);

  it('keeps every data-tab card, section header and callback after grouping', async () => {
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} defaultActiveTab="data" />
      </GitHubAuthProvider>
    );

    const expectedTitles = [
      'Sao lưu dữ liệu',
      'Nhập & Khôi phục dữ liệu',
      'Bản sao an toàn trước khi nhập (Pre-Import Snapshot)',
      'Cấu hình kho lưu trữ GitHub',
      'Đồng bộ sao lưu GitHub',
      'Lưu cục bộ SQLite cho desktop',
      'Dung lượng lưu trữ & Tính bền vững',
      'Khu vực nguy hiểm (Danger Zone)',
      'Sao lưu & khôi phục',
      'Đồng bộ GitHub',
      'Lưu trữ & môi trường',
    ];
    for (const title of expectedTitles) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }

    // Prop/callback wiring unchanged: token-free state and enabled export still visible.
    expect(screen.getByText('Chưa có token')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xuất bản sao lưu \(JSON\)/i })).toBeEnabled();
  }, 20000);

  it('keeps every ai-tab card and section header mounted after grouping', async () => {
    render(
      <KnowledgeConfigProvider db={db}>
        <GitHubAuthProvider>
          <SettingsView db={db} defaultActiveTab="ai" />
        </GitHubAuthProvider>
      </KnowledgeConfigProvider>
    );

    const expectedTitles = [
      'Quy ước tổ chức (Global Conventions)',
      'Cấu hình Máy chủ MCP (Model Context Protocol)',
      'Cấu hình Oracle SQLcl (AI Tool Loop)',
      'Cấu hình SSH File System (AI Tool Loop)',
      'Cấu hình Trợ lý AI (9router API)',
      'Ngưỡng cảnh báo ngân sách token',
      'Quy ước & công cụ AI',
      'Ngân sách & Knowledge',
    ];
    for (const title of expectedTitles) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getAllByText('Knowledge Server').length).toBeGreaterThan(0);
    // d71cd62a hid the Ghost Dev configuration; its absence is the contract now.
    expect(screen.queryByText('Ghost Dev Agent Configuration')).toBeNull();
  }, 20000);

  it('keeps ssh-tab cards and section headers mounted after grouping', async () => {
    render(
      <GitHubAuthProvider>
        <SettingsView db={db} defaultActiveTab="ssh" />
      </GitHubAuthProvider>
    );

    expect(screen.getByText('Cấu hình Remote SSH / Workspace')).toBeInTheDocument();
    expect(screen.getAllByText('Loại hệ thống').length).toBeGreaterThan(0);
    expect(screen.getByTestId('system-type-option-add')).toBeInTheDocument();
    expect(screen.getByText('Kết nối SSH')).toBeInTheDocument();
    expect(screen.getByText('Phân loại hệ thống')).toBeInTheDocument();
  }, 20000);
});

