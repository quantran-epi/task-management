import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { TaskPlannerDatabase } from '../../../src/db/index';
import { ImportPreviewModal } from '../../../src/components/settings/ImportPreviewModal';
import { APP_MARKER, CURRENT_SCHEMA_VERSION } from '../../../src/services/backup/exportBackup';

// `useNotification()` is `AntApp.useApp().notification`; without an <AntApp> ancestor it is an
// empty object and the restore callback throws before `onRestoreSuccess` ever fires.
const renderModal = (element: React.ReactElement) => render(<AntApp>{element}</AntApp>);

describe('ImportPreviewModal', () => {
  let testDb: TaskPlannerDatabase;

  beforeEach(async () => {
    testDb = new TaskPlannerDatabase('TestImportModal_' + Math.random().toString(36).slice(2));
    await testDb.open();
  });

  afterEach(async () => {
    await testDb.delete();
  });

  // D-49: v11 envelopes are CR-centric. A `projects`/`milestones` table is a pre-31.2 backup
  // and is rejected at the envelope stage, so the fixture must not carry one.
  const validPayload = {
    app: APP_MARKER,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: '2026-09-27T10:00:00.000Z',
    tables: {
      changeRequests: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Imported CR',
          code: 'CR-IMPORT-01',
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

  it('renders envelope metadata and 4-column comparison table for valid backup', async () => {
    renderModal(<ImportPreviewModal
        open={true}
        payload={validPayload}
        rawFileName="test-backup.json"
        db={testDb}
        onClose={vi.fn()}
        onRestoreSuccess={vi.fn()}
      />
    );

    expect(screen.getByText('test-backup.json')).toBeInTheDocument();
    expect(screen.getByText(/Phiên bản/)).toBeInTheDocument();
    // 4-column table headers
    expect(screen.getByText('Bảng dữ liệu')).toBeInTheDocument();
    expect(screen.getByText('Hiện tại trong máy')).toBeInTheDocument();
    expect(screen.getByText('Tệp nhập vào')).toBeInTheDocument();
    expect(screen.getByText('Chênh lệch')).toBeInTheDocument();
  });

  it('disables confirm button until exact keyword RESTORE is typed', async () => {
    const handleRestoreSuccess = vi.fn();
    const handleClose = vi.fn();

    renderModal(<ImportPreviewModal
        open={true}
        payload={validPayload}
        rawFileName="test-backup.json"
        db={testDb}
        onClose={handleClose}
        onRestoreSuccess={handleRestoreSuccess}
      />
    );

    const okButton = screen.getByRole('button', { name: /Xác nhận khôi phục/i });
    expect(okButton).toBeDisabled();

    const input = screen.getByPlaceholderText('RESTORE');
    fireEvent.change(input, { target: { value: 'restore' } });
    expect(okButton).toBeDisabled();

    fireEvent.change(input, { target: { value: 'RESTORE' } });
    expect(okButton).not.toBeDisabled();

    fireEvent.click(okButton);
    await waitFor(() => {
      expect(handleRestoreSuccess).toHaveBeenCalled();
    });
  });

  it('renders error list and blocks confirm button when payload is invalid', async () => {
    const invalidPayload = {
      app: 'wrong-app',
      schemaVersion: 1,
      tables: {},
      counts: {},
    };

    renderModal(<ImportPreviewModal
        open={true}
        payload={invalidPayload}
        rawFileName="invalid-backup.json"
        db={testDb}
        onClose={vi.fn()}
        onRestoreSuccess={vi.fn()}
      />
    );

    expect(screen.getByText(/Tệp sao lưu không hợp lệ/i)).toBeInTheDocument();
    const okButton = screen.getByRole('button', { name: /Xác nhận khôi phục/i });
    expect(okButton).toBeDisabled();
  });

  // UIUX Round 8. The modal validates `payload` itself, so each case is a real envelope shape
  // rather than a stubbed result — what the user actually hits on import.
  describe('version-gate alerts', () => {
    // Only the schemaVersion (or app) field changes; the rest of the HEAD fixture is already a
    // payload that validates, so each case has the version gate as its sole problem.

    const renderWith = (payloadObj: unknown) =>
      renderModal(<ImportPreviewModal
          open={true}
          payload={payloadObj}
          rawFileName="b.json"
          db={testDb}
          onClose={vi.fn()}
          onRestoreSuccess={vi.fn()}
        />
      );

    it('a newer-app file shows the update hint and no row table', async () => {
      renderWith({ ...validPayload, schemaVersion: 999 });
      // Content-based, not alert-counting: antd's Alert and notifications both carry `role=alert`.
      expect(
        await screen.findByText(/đến từ phiên bản ứng dụng mới hơn/i)
      ).toBeInTheDocument();
      // `Descriptions bordered` is ALSO a <table>, so detect the error table by its header.
      expect(screen.queryByText('Vị trí')).toBeNull();
      expect(screen.queryByText('Tệp sao lưu không hợp lệ')).toBeNull();
    });

    it('a too-old file gets its own hint, not the generic invalid-file wording', async () => {
      renderWith({ ...validPayload, schemaVersion: 12 });
      expect(await screen.findByText('Bản sao lưu quá cũ')).toBeInTheDocument();
      // Distinguishable from a corrupt file, and no error table to tabulate.
      expect(screen.queryByText('Tệp sao lưu không hợp lệ')).toBeNull();
      expect(screen.queryByText('Vị trí')).toBeNull();
    });

    it('a newer app with another envelope defect shows both alerts and a table without the version row', async () => {
      // `validateBackupPayload` aborts before table inspection once an envelope error exists, so
      // "newer AND bad ROWS" cannot occur. "Newer AND another envelope defect" can, and it is
      // the case that must show both alerts rather than hiding the second problem.
      renderWith({ ...validPayload, schemaVersion: 999, app: 'wrong-app' });
      // Both problems visible: the update hint AND the generic error alert.
      expect(await screen.findByText(/đến từ phiên bản ứng dụng mới hơn/i)).toBeInTheDocument();
      expect(screen.getByText('Tệp sao lưu không hợp lệ')).toBeInTheDocument();
      // The version complaint is explained by its own alert, so it must not also be a table row.
      expect(await screen.findByText('Vị trí')).toBeInTheDocument();
      expect(screen.queryByText(/không tương thích/)).toBeNull();
    });

    it('a corrupt file shows the generic error alert plus the row table', async () => {
      renderWith({ ...validPayload, app: 'wrong-app' });
      expect(await screen.findByText(/Tệp sao lưu không hợp lệ/i)).toBeInTheDocument();
      expect(screen.getByText('Vị trí')).toBeInTheDocument();
    });

    it('renders N/A, never "Invalid Date", for an unparseable export timestamp', async () => {
      renderWith({ app: APP_MARKER, schemaVersion: 999, exportedAt: 'hello', tables: {}, counts: {} });
      expect(await screen.findByText('999')).toBeInTheDocument();
      expect(screen.queryByText(/Invalid Date/)).toBeNull();
    });

    it('the too-old copy names the FILE version and never claims projects/milestones', async () => {
      renderWith({ ...validPayload, schemaVersion: 12 });
      // Two independent things this copy got wrong before: it said "dưới v13" without ever naming
      // what the file actually is, and the shared legacy message promised projects/milestones —
      // tables a v11/v12 (CR-centric) file does not contain.
      expect(await screen.findByText(/phiên bản sơ đồ v12 \(thấp hơn v13/)).toBeInTheDocument();
      expect(screen.queryByText(/projects/)).toBeNull();
      expect(screen.queryByText('Tệp sao lưu không hợp lệ')).toBeNull();
    });

    it('shows the envelope fields from the raw payload when validation fails', async () => {
      // Before: envelope is only set on success, so a newer-app file printed "Ứng dụng: N/A"
      // directly under an alert saying it came from a newer app.
      renderWith({
        app: APP_MARKER,
        schemaVersion: 999,
        exportedAt: '2026-11-30T10:00:00.000Z',
        tables: {},
        counts: {},
      });
      expect(await screen.findByText('999')).toBeInTheDocument();
      expect(screen.queryByText('N/A')).toBeNull();
      expect(screen.getAllByText(APP_MARKER).length).toBeGreaterThan(0);
    });
  });
});
