import React, { useMemo } from 'react';
import { Button, Card, Empty, Table, Tag, Typography } from '../components/ui';
import { FlagOutlined, LinkOutlined } from '../components/ui/icon';
import { useLiveQuery } from 'dexie-react-hooks';
import { db as defaultDb, type TaskPlannerDatabase } from '../db';
import { getCrMilestone } from '../db/repositories/crMilestoneRepo';
import { getChangeRequest } from '../db/repositories/changeRequestRepo';
import { EntityNotesSection } from '../components/notes/EntityNotesSection';
import { useLayoutStore } from '../workbench/store/layoutStore';
import { formatMinutes } from '../utils/time';
import type { Task } from '../types/models';
import './cr-detail.css';

export interface CrMilestoneDetailViewProps {
  milestoneId: string;
  db?: TaskPlannerDatabase | undefined;
}

const mutedStyle: React.CSSProperties = { color: 'var(--fg-muted)', fontSize: 'var(--font-size-small)' };

export const CrMilestoneDetailView: React.FC<CrMilestoneDetailViewProps> = ({
  milestoneId,
  db = defaultDb,
}) => {
  const openTab = useLayoutStore((s) => s.openTab);

  const milestone = useLiveQuery(
    () => (milestoneId ? getCrMilestone(milestoneId, db) : undefined),
    [milestoneId, db]
  );
  const tasks = useLiveQuery(
    () => (milestoneId ? db.tasks.filter((t) => t.milestoneId === milestoneId).toArray() : []),
    [milestoneId, db]
  ) ?? [];
  const cr = useLiveQuery(
    async () => (milestone?.crId ? getChangeRequest(milestone.crId, db) : undefined),
    [milestone?.crId, db]
  );

  const stats = useMemo(() => {
    const done = tasks.filter((t) => t.status === 'Done').length;
    return {
      total: tasks.length,
      done,
      estimate: formatMinutes(tasks.reduce((sum, t) => sum + (t.estimateMinutes || 0), 0)),
    };
  }, [tasks]);

  if (!milestone) {
    return (
      <div data-testid="cr-milestone-detail-missing" style={{ padding: 32, textAlign: 'center' }}>
        <Empty description="Không tìm thấy mốc triển khai" />
      </div>
    );
  }

  const openCrDetail = () => {
    if (!cr) return;
    openTab({
      id: `cr-${cr.id}`,
      title: cr.code || cr.name,
      viewType: 'cr_detail',
      closable: true,
      params: { changeRequestId: cr.id },
    });
  };

  return (
    <div
      data-testid="cr-milestone-detail-root"
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-12)', padding: '12px 16px', maxWidth: 1400, margin: '0 auto' }}
    >
      <div
        style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--gap-12)',
          padding: '12px 16px', background: 'var(--bg-island)', borderRadius: 'var(--radius-control)', border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-6)', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-8)', flexWrap: 'wrap' }}>
            <FlagOutlined style={{ color: 'var(--accent)' }} />
            <Typography.Title level={4} data-testid="cr-milestone-detail-name" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
              {milestone.name}
            </Typography.Title>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-8)', flexWrap: 'wrap', ...mutedStyle }}>
            <span>CR cha</span>
            <Button
              type="link"
              size="small"
              data-testid="cr-milestone-detail-cr-link"
              icon={<LinkOutlined />}
              style={{ padding: 0, height: 'auto' }}
              onClick={openCrDetail}
            >
              {cr ? `${cr.code ? `${cr.code} — ` : ''}${cr.name}` : 'Không tìm thấy CR'}
            </Button>
            <span>Ngày mục tiêu</span>
            <span data-testid="cr-milestone-detail-target-date" style={{ fontFamily: 'var(--font-mono)', color: 'var(--fg)' }}>
              {milestone.targetDate ?? '—'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--gap-12)', flexWrap: 'wrap', ...mutedStyle }}>
            <span>Tạo</span>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--fg)' }}>{milestone.createdAt.slice(0, 10)}</span>
            <span>Cập nhật</span>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--fg)' }}>{milestone.updatedAt.slice(0, 10)}</span>
          </div>
        </div>
      </div>

      <div
        data-testid="cr-milestone-detail-stats"
        style={{
          display: 'flex', alignItems: 'center', gap: 'var(--gap-16)', flexWrap: 'wrap',
          padding: 'var(--gap-8) var(--gap-12)', background: 'var(--bg-island)',
          borderRadius: 'var(--radius-control)', border: '1px solid var(--border)',
        }}
      >
        {([
          ['TÁC VỤ', String(stats.total)],
          ['HOÀN THÀNH', `${stats.done}/${stats.total}`],
          ['ƯỚC TÍNH', stats.estimate],
        ] as const).map(([label, value], index) => (
          <React.Fragment key={label}>
            {index > 0 && <span style={{ width: 1, height: 20, background: 'var(--border)' }} />}
            <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
              <span style={mutedStyle}>{label}</span>
              <span style={{ fontFamily: 'monospace', fontSize: 'var(--font-size-small)', color: 'var(--fg)' }}>{value}</span>
            </span>
          </React.Fragment>
        ))}
      </div>

      <Card
        size="small"
        data-testid="cr-milestone-detail-tasks"
        title={<Typography.Text strong>Tác vụ ({tasks.length})</Typography.Text>}
        styles={{ body: { padding: 0 } }}
      >
        {tasks.length === 0 ? (
          <Empty description="Mốc này chưa có tác vụ" style={{ margin: '16px 0' }} />
        ) : (
          <Table<Task>
            dataSource={tasks}
            rowKey="id"
            size="small"
            pagination={false}
            scroll={{ x: 'max-content' }}
            columns={[
              {
                title: 'Tác vụ',
                dataIndex: 'name',
                key: 'name',
                render: (name: string) => <Typography.Text ellipsis>{name}</Typography.Text>,
              },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                width: 140,
                render: (status: string) => <Tag style={{ margin: 0 }}>{status}</Tag>,
              },
              {
                title: 'Ước tính',
                dataIndex: 'estimateMinutes',
                key: 'estimate',
                width: 120,
                render: (minutes: number | undefined) => (
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--font-size-small)' }}>
                    {formatMinutes(minutes || 0)}
                  </span>
                ),
              },
              {
                title: 'Hạn',
                dataIndex: 'deadline',
                key: 'deadline',
                width: 120,
                render: (deadline: string | undefined) => (
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--font-size-small)' }}>{deadline ?? '—'}</span>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Card
        size="small"
        data-testid="cr-milestone-detail-notes"
        title={<Typography.Text strong>Ghi chú</Typography.Text>}
        styles={{ body: { padding: 12 } }}
      >
        <EntityNotesSection entityType="crMilestone" entityId={milestone.id} db={db} />
      </Card>
    </div>
  );
};

export default CrMilestoneDetailView;
