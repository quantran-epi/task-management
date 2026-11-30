import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { TaskPlannerDatabase } from '../../../src/db/index';
import { BackupExportCard } from '../../../src/components/settings/BackupExportCard';
import { SettingsView } from '../../../src/views/SettingsView';
import * as exportBackupService from '../../../src/services/backup/exportBackup';
import * as ariaModule from '../../../src/components/common/AriaLiveRegion';

describe('BackupExportCard', () => {
  let testDb: TaskPlannerDatabase;

  beforeEach(async () => {
    testDb = new TaskPlannerDatabase('TestExportCardDB_' + Math.random().toString(36).slice(2));
    await testDb.open();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await testDb.delete();
  });

  it('renders card title, export button, and empty state when no backups exist', async () => {
    render(
      <AntApp>
        <BackupExportCard db={testDb} />
      </AntApp>
    );

    expect(screen.getByText('Sao lưu dữ liệu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xuất bản sao lưu \(JSON\)/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Chưa có lịch sử sao lưu/i)).toBeInTheDocument();
    });
  });

  it('displays formatted last backup timestamp and record count when metadata exists', async () => {
    await testDb.backupMetadata.add({
      id: '88888888-8888-4888-8888-888888888888',
      timestamp: '2026-09-27T14:30:00.000Z',
      appVersion: '0.1.0',
      recordCount: 42,
    });

    render(
      <AntApp>
        <BackupExportCard db={testDb} />
      </AntApp>
    );

    await waitFor(() => {
      expect(screen.getByText(/Lần sao lưu gần nhất/i)).toBeInTheDocument();
      expect(screen.getByText(/42 bản ghi/i)).toBeInTheDocument();
    });
  });

  it('handles export click: triggers export service, file download, notification, and aria announcement', async () => {
    const triggerDownloadSpy = vi.spyOn(exportBackupService, 'triggerDownload').mockImplementation(() => {});
    const announceSpy = vi.spyOn(ariaModule, 'announceToScreenReader').mockImplementation(() => {});
    render(
      <AntApp>
        <BackupExportCard db={testDb} />
      </AntApp>
    );

    const exportBtn = screen.getByRole('button', { name: /Xuất bản sao lưu \(JSON\)/i });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(triggerDownloadSpy).toHaveBeenCalledTimes(1);
    });

    expect(announceSpy).toHaveBeenCalledWith('Đang tạo tệp sao lưu...');
    // The card calls `useNotification()`, i.e. the `<App>` instance, so there is no static
    // method to spy on. Assert what the USER sees in the portal instead of an internal call —
    // that is the stronger claim, and it keeps working if the call site moves.
    expect(await screen.findByText('Đã xuất bản sao lưu thành công')).toBeInTheDocument();
    expect(announceSpy).toHaveBeenCalledWith(
      expect.stringContaining('Đã xuất bản sao lưu thành công')
    );

    // Verify backupMetadata was logged in DB
    const entries = await testDb.backupMetadata.toArray();
    expect(entries.length).toBeGreaterThan(0);
  });
});

describe('SettingsView two-tab organization (D-16)', () => {
  it('renders both tabs and displays BackupExportCard when data tab is active', async () => {
    render(<SettingsView defaultActiveTab="data" />);
    expect(screen.getByText('Công suất làm việc')).toBeInTheDocument();
    expect(screen.getByText('Sao lưu & Dữ liệu')).toBeInTheDocument();
    expect(screen.getByText('Sao lưu dữ liệu')).toBeInTheDocument();
  });
});

