import React, { useMemo, useState } from 'react';
import { Modal, Input, Typography, Alert, Table, Tag, Descriptions, Space, useNotification, DescriptionsItem, TableSummary } from '../ui';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../../db';
import { validateBackupPayload } from '../../services/backup/validateBackup';
import { tooOldBackupMessage } from '../../validation/backupSchemas';
import { restoreBackupPayload } from '../../services/backup/restoreBackup';
import { announceToScreenReader } from '../common/AriaLiveRegion';

const { Text, Paragraph } = Typography;

export interface ImportPreviewModalProps {
  open: boolean;
  payload: unknown;
  rawFileName: string;
  db?: TaskPlannerDatabase;
  onClose: () => void;
  onRestoreSuccess: (snapshotTime: string) => void;
}

interface TableComparisonRow {
  key: string;
  tableName: string;
  currentCount: number;
  incomingCount: number;
  delta: number;
}

/** Display names for the raw envelope/table keys that appear in validation errors. */
const FIELD_LABELS: Record<string, string> = {
  envelope: 'Thông tin tệp',
  tables: 'Bảng dữ liệu',
  schemaVersion: 'Phiên bản sơ đồ',
  table: 'Bảng',
};

const TABLE_NAMES: Record<string, string> = {
  changeRequests: 'Yêu cầu thay đổi (Change Requests)',
  crMilestones: 'Mốc triển khai (CR Milestones)',
  systems: 'Hệ thống (Systems)',
  tasks: 'Tác vụ (Tasks)',
  capacityRules: 'Quy tắc công suất (Capacity Rules)',
  capacityOverrides: 'Ngoại lệ công suất (Capacity Overrides)',
  plannedAllocations: 'Phân bổ kế hoạch (Planned Allocations)',
  telegramSettings: 'Cài đặt Telegram Bot',
  telegramWhitelist: 'Danh sách Whitelist Telegram',
};

export const ImportPreviewModal: React.FC<ImportPreviewModalProps> = ({
  open,
  payload,
  rawFileName,
  db = defaultDb,
  onClose,
  onRestoreSuccess,
}) => {
  const notification = useNotification();
  const [confirmText, setConfirmText] = useState('');
  const [loading, setLoading] = useState(false);

  // Validate payload in-memory
  const validationResult = useMemo(() => {
    if (!payload) {
      return { valid: false, errors: [] };
    }
    return validateBackupPayload(payload);
  }, [payload]);

  // Query current counts from local database
  const currentCounts = useLiveQuery(
    async () => {
      const [crs, cms, sys, t, cr, co, pa, ts, tw] = await Promise.all([
        db.changeRequests.count(),
        db.crMilestones.count(),
        db.systems.count(),
        db.tasks.count(),
        db.capacityRules.count(),
        db.capacityOverrides.count(),
        db.plannedAllocations.count(),
        db.telegramSettings.count(),
        db.telegramWhitelist.count(),
      ]);
      return {
        changeRequests: crs,
        crMilestones: cms,
        systems: sys,
        tasks: t,
        capacityRules: cr,
        capacityOverrides: co,
        plannedAllocations: pa,
        telegramSettings: ts,
        telegramWhitelist: tw,
      };
    },
    [db],
    {
      changeRequests: 0,
      crMilestones: 0,
      systems: 0,
      tasks: 0,
      capacityRules: 0,
      capacityOverrides: 0,
      plannedAllocations: 0,
      telegramSettings: 0,
      telegramWhitelist: 0,
    }
  );

  const comparisonData: TableComparisonRow[] = useMemo(() => {
    if (!validationResult.valid || !validationResult.envelope) {
      return [];
    }

    const incoming = validationResult.envelope.counts;
    const current = currentCounts ?? {
      changeRequests: 0,
      systems: 0,
      tasks: 0,
      capacityRules: 0,
      capacityOverrides: 0,
      plannedAllocations: 0,
    };

    return Object.keys(TABLE_NAMES).map((tableKey) => {
      const cur = (current as any)[tableKey] ?? 0;
      const inc = (incoming as any)[tableKey] ?? 0;
      return {
        key: tableKey,
        tableName: TABLE_NAMES[tableKey] || tableKey,
        currentCount: cur,
        incomingCount: inc,
        delta: inc - cur,
      };
    });
  }, [validationResult, currentCounts]);

  const handleConfirmRestore = async () => {    if (confirmText !== 'RESTORE' || !validationResult.valid || !validationResult.envelope) {
      return;
    }

    setLoading(true);
    try {
      const { totalRestored, snapshotTime } = await restoreBackupPayload(
        validationResult.envelope,
        db
      );

      announceToScreenReader(`Khôi phục thành công ${totalRestored} bản ghi vào hệ thống.`);
      notification.success({
        message: 'Khôi phục dữ liệu thành công',
        description: `Đã khôi phục ${totalRestored} bản ghi. Bản snapshot an toàn đã được lưu trước khi ghi đè.`,
        duration: 5,
      });

      setConfirmText('');
      onRestoreSuccess(snapshotTime);
      onClose();
    } catch (err: any) {
      notification.error({
        message: 'Lỗi khôi phục cơ sở dữ liệu',
        description: err?.message || 'Đã có lỗi xảy ra trong quá trình khôi phục.',
      });
    } finally {
      setLoading(false);
    }
  };

  const comparisonColumns = [
    {
      title: 'Bảng dữ liệu',
      dataIndex: 'tableName',
      key: 'tableName',
      render: (text: string) => <Text strong>{text}</Text>,
    },
    {
      title: 'Hiện tại trong máy',
      dataIndex: 'currentCount',
      key: 'currentCount',
      width: 160,
      align: 'right' as const,
    },
    {
      title: 'Tệp nhập vào',
      dataIndex: 'incomingCount',
      key: 'incomingCount',
      width: 140,
      align: 'right' as const,
    },
    {
      title: 'Chênh lệch',
      dataIndex: 'delta',
      key: 'delta',
      width: 130,
      align: 'right' as const,
      render: (delta: number) => {
        if (delta > 0) {
          return <Tag color="success">+{delta}</Tag>;
        }
        if (delta < 0) {
          return <Tag color="error">{delta}</Tag>;
        }
        return <Tag color="default">0</Tag>;
      },
    },
  ];

  // A backup from a NEWER app version fails the envelope check alone: every row is fine, only
  // the reader is old. Listing table/field errors there would imply the file is corrupt, so this
  // case gets its own explanation and no error table.
  // Branch on the machine code, never on the copy: rewording the message must not silently send
  // a "newer app" file back to the row-error table.
  const newerAppVersion = validationResult.errors.some((err) => err.code === 'SCHEMA_TOO_NEW');
  // The version gate is the only complaint ⇒ the file is intact, just newer: nothing to tabulate.
  const newerAppVersionOnly = newerAppVersion
    && validationResult.errors.every((err) => err.code === 'SCHEMA_TOO_NEW');

  // A too-OLD envelope is the mirror case: the file is intact but written for a model this app
  // no longer imports. It used to share the generic red "invalid" alert with a corrupt file, so a
  // user could not tell "upgrade/downgrade the app" from "this file is broken".
  const olderAppVersion = validationResult.errors.some((err) => err.code === 'SCHEMA_TOO_OLD');
  const olderAppVersionOnly = olderAppVersion
    && validationResult.errors.every((err) => err.code === 'SCHEMA_TOO_OLD');

  // The envelope is only populated when validation PASSES, which made a newer-app file show
  // "Ứng dụng: N/A" right next to an alert saying it came from a newer app. Read the raw fields
  // for DISPLAY only — the decision above still comes from error codes, never from these values.
  const rawEnvelope = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const displaySchemaVersion =
    validationResult.envelope?.schemaVersion
    ?? (typeof rawEnvelope.schemaVersion === 'number' ? rawEnvelope.schemaVersion : 'N/A');
  // A string is not enough: `new Date('hello')` renders "Invalid Date", which is worse than the
  // `N/A` this fallback replaced. Only accept a value that actually parses.
  const rawExportedAt =
    typeof rawEnvelope.exportedAt === 'string' && !Number.isNaN(Date.parse(rawEnvelope.exportedAt))
      ? rawEnvelope.exportedAt
      : null;
  const displayExportedAt = validationResult.envelope?.exportedAt ?? rawExportedAt;
  const displayApp =
    validationResult.envelope?.app
    ?? (typeof rawEnvelope.app === 'string' ? rawEnvelope.app : 'N/A');

  // Raw JSON keys leaked into the UI ("envelope"/"tables"/"schemaVersion"). Translate at the
  // DISPLAY layer only; an unmapped key keeps its original spelling.
  const labelFor = (key: string) => FIELD_LABELS[key] ?? key;
  const errorColumns = [
    {
      title: 'Vị trí',
      dataIndex: 'table',
      key: 'table',
      width: 140,
      render: (t: string) => <Tag color="volcano">{labelFor(t)}</Tag>,
    },
    {
      title: 'Trường lỗi',
      dataIndex: 'field',
      key: 'field',
      width: 150,
      render: (f: string) => <Text code>{labelFor(f)}</Text>,
    },
    {
      title: 'Mô tả',
      dataIndex: 'message',
      key: 'message',
    },
  ];

  return (
    <Modal
      title="Xem trước & Xác nhận Khôi phục"
      open={open}
      width={720}
      onCancel={() => {
        setConfirmText('');
        onClose();
      }}
      onOk={handleConfirmRestore}
      okText="Xác nhận khôi phục"
      cancelText="Hủy"
      okButtonProps={{
        danger: true,
        disabled: confirmText !== 'RESTORE' || !validationResult.valid,
        loading,
      }}
      maskClosable={!loading}
      closable={!loading}
    >
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <Descriptions size="small" bordered column={2}>
          <DescriptionsItem label="Tên tệp">{rawFileName}</DescriptionsItem>
          <DescriptionsItem label="Phiên bản sơ đồ">{displaySchemaVersion}</DescriptionsItem>
          <DescriptionsItem label="Thời gian xuất">
            {displayExportedAt ? new Date(displayExportedAt).toLocaleString('vi-VN') : 'N/A'}
          </DescriptionsItem>
          <DescriptionsItem label="Ứng dụng">{displayApp}</DescriptionsItem>
        </Descriptions>

        {!validationResult.valid ? (
          <div>
            {/* Decision: a newer-app file shows the update hint and hides the row table ONLY when
                the version gate is the sole problem. If rows are broken too, both are shown —
                hiding real corruption to show a friendlier message would be the worse bug. */}
            {newerAppVersion && (
              <Alert
                type="warning"
                showIcon
                message="Bản sao lưu đến từ phiên bản ứng dụng mới hơn"
                description="Tệp này được tạo bởi một bản TaskMate mới hơn bản đang chạy. Hãy cập nhật ứng dụng rồi nhập lại. Dữ liệu hiện tại trong máy hoàn toàn an toàn và không bị thay đổi."
                style={{ marginBottom: newerAppVersionOnly ? 0 : 12 }}
              />
            )}
            {olderAppVersion && (
              <Alert
                type="warning"
                showIcon
                message="Bản sao lưu quá cũ"
                description={tooOldBackupMessage(rawEnvelope.schemaVersion)}
                style={{ marginBottom: olderAppVersionOnly ? 0 : 12 }}
              />
            )}
            {!newerAppVersionOnly && !olderAppVersionOnly && (
              <>
                <Alert
                  type="error"
                  showIcon
                  message="Tệp sao lưu không hợp lệ"
                  description="Tệp sao lưu có cấu trúc không đúng định dạng hoặc vi phạm tính toàn vẹn quan hệ. Dữ liệu hiện tại trong máy hoàn toàn an toàn và không bị thay đổi."
                  style={{ marginBottom: 12 }}
                />
                <Table
                  size="small"
                  dataSource={validationResult.errors
                    .filter((err) => err.code !== 'SCHEMA_TOO_NEW' && err.code !== 'SCHEMA_TOO_OLD')
                    .map((err, idx) => ({ ...err, key: idx }))}
                  columns={errorColumns}
                  pagination={{ pageSize: 5 }}
                />
              </>
            )}
          </div>
        ) : (
          <div>
            <Alert
              type="warning"
              showIcon
              message="Hành động thay thế toàn bộ dữ liệu"
              description="Quá trình này sẽ xóa dữ liệu hiện tại trong 6 bảng và thay thế bằng nội dung tệp sao lưu. Hệ thống sẽ tự động tạo một bản snapshot an toàn để bạn có thể hoàn tác nếu cần."
              style={{ marginBottom: 16 }}
            />

            <Table
              size="small"
              dataSource={comparisonData}
              columns={comparisonColumns}
              pagination={false}
              summary={(pageData) => {
                const totalCur = pageData.reduce((sum, row) => sum + row.currentCount, 0);
                const totalInc = pageData.reduce((sum, row) => sum + row.incomingCount, 0);
                const totalDelta = totalInc - totalCur;

                return (
                  <TableSummary.Row style={{ fontWeight: 'bold' }}>
                    <TableSummary.Cell index={0}>Tổng cộng</TableSummary.Cell>
                    <TableSummary.Cell index={1} align="right">
                      {totalCur}
                    </TableSummary.Cell>
                    <TableSummary.Cell index={2} align="right">
                      {totalInc}
                    </TableSummary.Cell>
                    <TableSummary.Cell index={3} align="right">
                      {totalDelta > 0 ? (
                        <Tag color="success">+{totalDelta}</Tag>
                      ) : totalDelta < 0 ? (
                        <Tag color="error">{totalDelta}</Tag>
                      ) : (
                        <Tag color="default">0</Tag>
                      )}
                    </TableSummary.Cell>
                  </TableSummary.Row>
                );
              }}
            />

            <div style={{ marginTop: 16 }}>
              <Paragraph>
                Nhập chính xác từ khóa <Text code strong>RESTORE</Text> bên dưới để mở khóa nút xác nhận:
              </Paragraph>
              <Input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="RESTORE"
                aria-label="Xác nhận từ khóa RESTORE"
              />
            </div>
          </div>
        )}
      </Space>
    </Modal>
  );
};
