import { CheckCircleOutlined, CloseCircleOutlined, CloudOutlined, DatabaseOutlined, DeleteOutlined, EditOutlined, EyeOutlined, LoadingOutlined, MoreOutlined, PlayCircleOutlined, ReloadOutlined, WarningOutlined } from '../components/ui/icon';
import { Alert, Button, Card, Checkbox, Descriptions, Dropdown, Empty, Input, Modal, Progress, Select, Skeleton, Space, Statistic, Table, Tag, Tooltip, Typography, useAntdToken, useMessage, useTaskMateModal, DescriptionsItem, SearchInput } from '../components/ui';
import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db as defaultDb, type TaskPlannerDatabase } from '../db';
import {
  computeNoteHashesCached,
  updateDocumentSet,
  updatePresentationOrder,
} from '../db/repositories/documentSetRepo';
import { updateNote } from '../db/repositories/noteRepo';
import { useLayoutStore } from './store/layoutStore';
import { AttemptHistoryList } from '../components/knowledge/AttemptHistoryList';
import { DocumentSetDeleteDialog } from '../components/knowledge/DocumentSetDeleteDialog';
import { DocumentSetForm } from '../components/knowledge/DocumentSetForm';
import { GraphEvidenceDrawer } from '../components/knowledge/GraphEvidenceDrawer';
import { PublishPreviewModal } from '../components/knowledge/PublishPreviewModal';
import { formatOversizedAtomicBlockError } from '../components/knowledge/PublishProgressPanel';
import { useOptionalKnowledgeConfig } from '../services/knowledge/knowledgeConfig';
import {
  createKnowledgeClient,
  KnowledgeClientError,
  type ChunkStatusItem,
  type ChunksListResponse,
  type GraphBuildStage,
  type GraphState,
  type GraphStatusResponse,
  type KnowledgeClient,
} from '../services/knowledge/knowledgeClient';
import type {
  CachedActiveSnapshotManifest,
  ChangePreview,
} from '../services/knowledge/changePreview';
import { PublishSession } from '../services/knowledge/publishOrchestrator';
import type { Note, PublishPrimaryState } from '../types/models';
import { foldForSearch, searchIncludes } from '../utils/searchText';
import { generateId } from '../utils/uuid';
import { VirtualizedList } from './virtual/VirtualizedList';

const { Text, Title, Paragraph } = Typography;

const STATE_UI = {
  'Never published': { label: 'Chưa xuất bản', icon: <CloudOutlined />, color: 'default' },
  'In sync': { label: 'Đã đồng bộ', icon: <CheckCircleOutlined />, color: 'success' },
  'Local changes': { label: 'Có thay đổi cục bộ', icon: <EditOutlined />, color: 'processing' },
  Publishing: { label: 'Đang xuất bản', icon: <LoadingOutlined spin />, color: 'processing' },
  Warning: { label: 'Cảnh báo', icon: <WarningOutlined />, color: 'warning' },
  Failed: { label: 'Thất bại', icon: <CloseCircleOutlined />, color: 'error' },
} as const;

export function publishStateLabel(state: PublishPrimaryState): string {
  return STATE_UI[state].label;
}

const GRAPH_STATE_UI: Record<GraphState, { label: string; color: string; icon: React.ReactNode }> = {
  'Never built': { label: 'Chưa xây dựng', color: 'default', icon: <CloudOutlined /> },
  Building: { label: 'Đang xây dựng', color: 'processing', icon: <LoadingOutlined spin /> },
  Active: { label: 'Đang hoạt động', color: 'success', icon: <CheckCircleOutlined /> },
  'Active with warnings': { label: 'Hoạt động có cảnh báo', color: 'warning', icon: <WarningOutlined /> },
  Failed: { label: 'Thất bại', color: 'error', icon: <CloseCircleOutlined /> },
};

const STAGE_LABELS: Record<GraphBuildStage, string> = {
  Preparing: 'Chuẩn bị',
  'Structured extraction': 'Trích xuất có cấu trúc',
  'Prose extraction': 'Trích xuất văn xuôi',
  Validation: 'Kiểm tra',
  'Retrieval generation': 'Tạo chỉ mục truy xuất',
  Activation: 'Kích hoạt',
};

const STAGE_PROGRESS: Record<GraphBuildStage, number> = {
  Preparing: 15,
  'Structured extraction': 35,
  'Prose extraction': 55,
  Validation: 75,
  'Retrieval generation': 90,
  Activation: 100,
};

export interface DocumentSetDetailProps {
  setId: string;
  db?: TaskPlannerDatabase | undefined;
  /** Test-only injection points; production always derives these from knowledge config/DB. */
  knowledgeClient?: KnowledgeClient | undefined;
  configured?: boolean | undefined;
  graphStatusOverride?: GraphStatusResponse | undefined;
}

interface DocumentRow {
  key: string;
  id: string;
  no: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  title: string;
  path: string;
  sizeBytes: number;
  updatedAt: string;
  status: PublishPrimaryState;
}

const STATUS_SHORT: Record<PublishPrimaryState, string> = {
  'Never published': 'Chưa XB',
  'In sync': 'Đồng bộ',
  'Local changes': 'Có thay đổi',
  Publishing: 'Đang XB',
  Warning: 'Cảnh báo',
  Failed: 'Thất bại',
};

const DOC_ROW_HEIGHT = 38;

interface DocumentRowActions {
  onQuickEdit: (row: DocumentRow) => void;
  onRename: (row: DocumentRow) => void;
  onCopyPath: (row: DocumentRow) => void;
  onRemove: (row: DocumentRow) => void;
  onMoveUp: (row: DocumentRow) => void;
  onMoveDown: (row: DocumentRow) => void;
}

const DocumentRowView = memo(function DocumentRowView({
  row,
  selected,
  onSelect,
  actions,
}: {
  row: DocumentRow;
  selected: boolean;
  onSelect: (id: string) => void;
  actions: DocumentRowActions;
}) {
  const ui = STATE_UI[row.status];
  const menuItems = useMemo(() => [
    { key: 'edit', label: 'Sửa nhanh' },
    { key: 'up', label: 'Đưa lên', disabled: !row.canMoveUp },
    { key: 'down', label: 'Đưa xuống', disabled: !row.canMoveDown },
    { key: 'rename', label: 'Đổi tên' },
    { key: 'copy', label: 'Sao chép đường dẫn' },
    { key: 'remove', label: 'Xoá khỏi bộ', danger: true },
  ], [row.canMoveUp, row.canMoveDown]);
  const onMenuClick = useCallback(({ key, domEvent }: { key: string; domEvent: React.SyntheticEvent<HTMLElement> }) => {
    domEvent.stopPropagation();
    if (key === 'edit') actions.onQuickEdit(row);
    else if (key === 'up') actions.onMoveUp(row);
    else if (key === 'down') actions.onMoveDown(row);
    else if (key === 'rename') actions.onRename(row);
    else if (key === 'copy') actions.onCopyPath(row);
    else if (key === 'remove') actions.onRemove(row);
  }, [actions, row]);
  return (
    <Dropdown menu={{ items: menuItems, onClick: onMenuClick }} trigger={['contextMenu']}>
      <div
        data-testid={`doc-row-${row.id}`}
        role="option"
        aria-selected={selected}
        aria-label={row.title}
        onClick={() => onSelect(row.id)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--gap-8)',
          height: DOC_ROW_HEIGHT,
          padding: '0 12px',
          cursor: 'pointer',
          boxSizing: 'border-box',
          borderBottom: '1px solid var(--ant-color-border, #f0f0f0)',
          background: selected ? 'var(--ant-color-primary-bg, #e6f4ff)' : undefined,
          fontSize: 'var(--font-size-small)',
        }}
      >
        <Text type="secondary" style={{ width: 28, flexShrink: 0 }}>{row.no}</Text>
        <Text strong ellipsis style={{ flex: '1 1 30%', minWidth: 0 }}>{row.title}</Text>
        <Text type="secondary" ellipsis style={{ flex: '1 1 30%', minWidth: 0 }}>{row.path}</Text>
        <Text type="secondary" style={{ width: 70, flexShrink: 0 }}>{formatBytes(row.sizeBytes)}</Text>
        <Text type="secondary" style={{ width: 92, flexShrink: 0 }}>{row.updatedAt.slice(0, 10)}</Text>
        <Tag color={ui.color} icon={ui.icon}>{STATUS_SHORT[row.status]}</Tag>
        <Dropdown menu={{ items: menuItems, onClick: onMenuClick }} trigger={['click']} placement="bottomRight">
          <Button
            type="text"
            size="small"
            className="doc-row-action"
            aria-label={`Thao tác: ${row.title}`}
            data-testid={`doc-row-menu-${row.id}`}
            onClick={(event) => event.stopPropagation()}
            icon={<MoreOutlined />}
          />
        </Dropdown>
      </div>
    </Dropdown>
  );
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Single home for every per-set action in the `doc_set` editor tab. All reads are local
 * (IndexedDB); the optional knowledge client powers publish/graph actions and the shared
 * delete dialog, never document browsing. This tab is the single home for per-set actions.
 */
export function DocumentSetDetail({
  setId,
  db = defaultDb,
  knowledgeClient: injectedClient,
  configured: configuredOverride,
  graphStatusOverride,
}: DocumentSetDetailProps) {
  const message = useMessage();
  const { token } = useAntdToken();
  const knowledgeConfig = useOptionalKnowledgeConfig();
  const configured = configuredOverride ?? Boolean(knowledgeConfig.enabled && knowledgeConfig.baseUrl);
  const client = useMemo<KnowledgeClient | undefined>(() => {
    if (injectedClient) return injectedClient;
    if (!db || !knowledgeConfig.enabled || !knowledgeConfig.baseUrl) return undefined;
    return createKnowledgeClient({
      baseUrl: knowledgeConfig.baseUrl,
      token: knowledgeConfig.token,
      db,
    });
  }, [injectedClient, db, knowledgeConfig.enabled, knowledgeConfig.baseUrl, knowledgeConfig.token]);

  const [reconcilingAttemptId, setReconcilingAttemptId] = useState<string>();
  const [reconciliationError, setReconciliationError] = useState<string>();
  const [offline, setOffline] = useState(false);
  const [previewSession, setPreviewSession] = useState<PublishSession | null>(null);
  const [preview, setPreview] = useState<ChangePreview | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Graph state & inspection
  const [graphStatus, setGraphStatus] = useState<GraphStatusResponse | undefined>(graphStatusOverride);
  const [graphLoading, setGraphLoading] = useState(false);
  const [rebuildConfirmOpen, setRebuildConfirmOpen] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [evidenceDrawerOpen, setEvidenceDrawerOpen] = useState(false);
  const [connectivityUncertain, setConnectivityUncertain] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [chunkModalOpen, setChunkModalOpen] = useState(false);
  const [chunkData, setChunkData] = useState<ChunksListResponse | null>(null);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [retryingChunkId, setRetryingChunkId] = useState<string | null>(null);

  const set = useLiveQuery(async () => {
    if (!db) return null;
    return (await db.documentSets.get(setId)) ?? null;
  }, [db, setId], null);

  const documentIdsKey = set?.documentIds.join(',') ?? '';
  const documents = useLiveQuery(async () => {
    if (!db || !set) return [] as Note[];
    const found = await db.notes.bulkGet(set.documentIds);
    return found.filter((note): note is Note => Boolean(note) && note?.type !== 'folder');
  }, [db, set?.id, documentIdsKey], [] as Note[]);

  const allNotes = useLiveQuery(async () => {
    if (!db) return [] as Note[];
    return db.notes.toArray();
  }, [db], [] as Note[]);
  const allSets = useLiveQuery(async () => {
    if (!db) return [] as import('../types/models').DocumentSet[];
    return db.documentSets.toArray();
  }, [db], [] as import('../types/models').DocumentSet[]);
  const formNotes = useMemo(
    () => allNotes.filter((note) => note.type !== 'folder' && note.type !== 'diagram' && !note.deletedAt),
    [allNotes]
  );

  const publishData = useLiveQuery(async () => {
    if (!db || !set) return { publishedDocuments: [], attempts: [] } as {
      publishedDocuments: import('../types/models').PublishedDocumentMetadata[];
      attempts: import('../types/models').PublishAttemptCache[];
    };
    const [publishedDocuments, attempts] = await Promise.all([
      db.publishedDocuments.where('setId').equals(set.id).toArray(),
      db.publishAttempts.where('setId').equals(set.id).toArray(),
    ]);
    return { publishedDocuments, attempts };
  }, [db, set?.id], {
    publishedDocuments: [],
    attempts: [],
  } as {
    publishedDocuments: import('../types/models').PublishedDocumentMetadata[];
    attempts: import('../types/models').PublishAttemptCache[];
  });

  const hashCache = useRef(new Map<string, { updatedAt: string; length: number; hash: string }>());
  const noteHashes = useLiveQuery(
    async () => computeNoteHashesCached(documents, hashCache.current),
    [db, set?.id, documentIdsKey, documents],
    {} as Record<string, string>
  );
  const hashesReady = documents.length === 0 || Object.keys(noteHashes).length === documents.length;

  // WR-02: publishedDocuments alone is not authoritative. An attempt can be Publishing,
  // reconcile can fail mid-terminal, or a backup may predate the metadata rows. If we
  // cannot rule out a remote snapshot, keep the gated published delete path.
  const published = publishData.publishedDocuments.length > 0 || publishData.attempts.length > 0;

  const publishView = useMemo(() => {
    const attempts = [...publishData.attempts].sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)
    );
    const publishing = attempts.find((attempt) => attempt.status === 'Publishing');
    if (publishing) {
      return { state: 'Publishing' as PublishPrimaryState, activeAttemptId: publishing.id };
    }
    const newestTerminal = attempts[0];
    if (newestTerminal?.status === 'Failed' || newestTerminal?.status === 'Warning') {
      return { state: newestTerminal.status as PublishPrimaryState, activeAttemptId: undefined };
    }
    const metadata = publishData.publishedDocuments;
    if (metadata.length === 0) {
      return { state: 'Never published' as PublishPrimaryState, activeAttemptId: undefined };
    }
    // WR-02: while the live hash query is still initializing, hashes are unknown — not stale.
    // Falling through would classify every published set as "Local changes" for a few ticks.
    if (!hashesReady) {
      return { state: 'In sync' as PublishPrimaryState, activeAttemptId: undefined };
    }
    const metadataById = new Map(metadata.map((item) => [item.documentId, item]));
    const membershipMatches =
      metadata.length === set?.documentIds.length &&
      (set?.documentIds ?? []).every((documentId) => metadataById.has(documentId));
    const hashesMatch =
      membershipMatches &&
      (set?.documentIds ?? []).every(
        (documentId) => noteHashes[documentId] === metadataById.get(documentId)?.publishedContentHash
      );
    return {
      state: (hashesMatch ? 'In sync' : 'Local changes') as PublishPrimaryState,
      activeAttemptId: undefined,
    };
  }, [publishData, noteHashes, hashesReady, set?.documentIds, documents]);

  const state = publishView.state;
  const activeAttemptId = publishView.activeAttemptId;
  const stateUi = STATE_UI[state];
  const activeSummary = publishData.publishedDocuments.length > 0
    ? `${publishData.publishedDocuments.length} tài liệu trong ảnh chụp đang hoạt động`
    : undefined;
  const cachedAt = useMemo(() => {
    const completed = publishData.attempts.filter((attempt) => attempt.completedAt);
    if (!completed.length) return undefined;
    completed.sort(
      (a, b) => new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime()
    );
    return completed[0]?.completedAt;
  }, [publishData.attempts]);
  const previewDisabled = !set?.documentIds.length || !configured || state === 'Publishing';

  // Fetch graph status when this tab's set or client changes (tab is always mounted when active).
  useEffect(() => {
    if (graphStatusOverride) {
      setGraphStatus(graphStatusOverride);
      return;
    }
    if (!setId || !client) {
      setGraphStatus(undefined);
      return;
    }

    let active = true;
    setGraphLoading(true);
    setConnectivityUncertain(false);

    client
      .getGraphStatus(setId)
      .then((res) => {
        if (!active) return;
        setGraphStatus(res);
        setOffline(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err?.code === 'NETWORK_ERROR') {
          setConnectivityUncertain(true);
          setOffline(true);
        }
      })
      .finally(() => {
        if (active) setGraphLoading(false);
      });

    return () => {
      active = false;
    };
  }, [setId, client, graphStatusOverride]);

  const handleReconcileAttempt = async () => {
    if (!configured || !activeAttemptId || reconcilingAttemptId) return;
    setReconcilingAttemptId(activeAttemptId);
    setReconciliationError(undefined);
    try {
      const cachedAttempt = await db.publishAttempts.get(activeAttemptId);
      if (!cachedAttempt?.submittedDocuments?.length) {
        setReconciliationError('Không thể tiếp tục kiểm tra: thiếu ảnh chụp đã gửi được lưu cục bộ.');
        return;
      }
      const reconcileClient = client ?? createKnowledgeClient({
        baseUrl: knowledgeConfig.baseUrl,
        token: knowledgeConfig.token,
        db,
      });
      const result = await new PublishSession({ client: reconcileClient, db }).pollAcceptedAttempt(activeAttemptId);
      if (result.uncertain) {
        setOffline(true);
        setReconciliationError('Mất kết nối — chưa xác định kết quả.');
      }
    } catch {
      setReconciliationError('Không thể kiểm tra trạng thái. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setReconcilingAttemptId(undefined);
    }
  };

  const handlePreviewDocumentSet = async () => {
    if (!set || !configured || previewLoading) {
      if (!configured) message.warning('Hãy cấu hình Knowledge Server trước khi xuất bản.');
      return;
    }
    setPreviewLoading(true);
    try {
      const previewClient = client ?? createKnowledgeClient({
        baseUrl: knowledgeConfig.baseUrl,
        token: knowledgeConfig.token,
        db,
      });
      let activeManifest: CachedActiveSnapshotManifest | null = null;
      try {
        activeManifest = await previewClient.getSnapshotManifest(set.id);
      } catch (err: unknown) {
        if (
          err instanceof KnowledgeClientError &&
          err.status === 404 &&
          err.serverCode === 'SNAPSHOT_NOT_FOUND'
        ) {
          activeManifest = null;
        } else {
          if (err instanceof KnowledgeClientError) {
            if (err.code === 'NETWORK_ERROR') {
              message.error('Không thể kết nối Knowledge Server. Kiểm tra máy chủ và mạng rồi thử lại.');
            } else if (err.status === 401) {
              message.error('Token phiên không hợp lệ hoặc đã hết hạn.');
            } else if (err.status === 403) {
              message.error('Token phiên không có quyền truy cập Knowledge Server.');
            } else if (err.code === 'INVALID_RESPONSE') {
              message.error('Knowledge Server phản hồi không hợp lệ.');
            } else {
              message.error('Máy chủ Knowledge Server gặp lỗi khi kiểm tra ảnh chụp.');
            }
          } else {
            message.error('Không thể kiểm tra ảnh chụp trên Knowledge Server.');
          }
          return;
        }
      }
      const session = new PublishSession({ client: previewClient, db });
      const setNotes = formNotes.filter((note) => set.documentIds.includes(note.id));
      const nextPreview = await session.buildPreview({ documentSet: set, notes: setNotes, activeManifest });
      setPreviewSession(session);
      setPreview(nextPreview);
      setPreviewModalOpen(true);
    } catch (error: unknown) {
      message.error(formatOversizedAtomicBlockError(error) ?? 'Không thể tạo bản xem trước xuất bản.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSaveDocumentSet = async (value: import('../components/knowledge/DocumentSetForm').DocumentSetFormValue) => {
    try {
      await updateDocumentSet(setId, value, db);
      setConfigOpen(false);
      message.success('Đã cập nhật bộ tài liệu');
    } catch (err) {
      console.error('Failed to save document set:', err);
      message.error(err instanceof Error ? err.message : 'Không thể lưu bộ tài liệu');
    }
  };

  const handleTriggerRebuild = async () => {
    if (!client) return;
    setRebuildConfirmOpen(false);
    setRebuilding(true);
    setConnectivityUncertain(false);

    const rebuildKey = generateId();

    try {
      const rebuildAccepted = await client.triggerGraphRebuild(setId, rebuildKey);
      message.info('Đã bắt đầu xây dựng lại đồ thị tri thức.');

      let finalStatus = await client.pollGraphStatus(setId, {
        initialDelayMs: 800,
        maxDelayMs: 2000,
        onProgress: (liveStatus) => setGraphStatus(liveStatus),
      });

      if (
        finalStatus.state !== 'Failed' &&
        !finalStatus.uncertain &&
        (finalStatus.candidateStatus === 'READY' ||
          (finalStatus.state === 'Never built' && rebuildAccepted.candidateSnapshotId))
      ) {
        const candidateId = finalStatus.candidateSnapshotId || rebuildAccepted.candidateSnapshotId;
        finalStatus = await client.activateGraphCandidate(setId, candidateId);
      }

      setGraphStatus(finalStatus);
      if (finalStatus.state === 'Failed') {
        message.error(finalStatus.error?.message ?? 'Xây dựng đồ thị tri thức thất bại.');
      } else if (finalStatus.uncertain) {
        setConnectivityUncertain(true);
        setOffline(true);
        message.warning('Mất kết nối — chưa xác định kết quả xây dựng đồ thị.');
      } else {
        message.success('Xây dựng đồ thị tri thức hoàn tất.');
      }
    } catch (err: any) {
      if (err?.code === 'NETWORK_ERROR') {
        setConnectivityUncertain(true);
        setOffline(true);
      } else {
        message.error(err instanceof Error ? err.message : 'Xây dựng lại đồ thị thất bại.');
      }
    } finally {
      setRebuilding(false);
    }
  };

  const handleFetchChunks = async () => {
    if (!client) return;
    setChunkLoading(true);
    try {
      setChunkData(await client.getGraphChunks(setId));
    } catch {
      message.error('Không thể lấy danh sách trạng thái từng phần.');
    } finally {
      setChunkLoading(false);
    }
  };

  const handleRetrySelectiveChunks = async (
    optionsOrChunkIds?: string[] | { chunkIds?: string[]; mode?: 'pending' | 'failed' | 'all' }
  ) => {
    if (!client) return;
    setRebuilding(true);
    setConnectivityUncertain(false);
    try {
      message.loading({ content: 'Đang bắt đầu xử lý các phần đã chọn...', key: 'retry-chunks', duration: 0 });
      const accepted = await client.retryGraphChunks(setId, optionsOrChunkIds);
      message.success({ content: 'Đã nhận yêu cầu xử lý trích xuất.', key: 'retry-chunks' });
      await handleFetchChunks();

      let finalStatus = await client.pollGraphStatus(setId, {
        initialDelayMs: 1500,
        maxDelayMs: 4000,
        onProgress: (status) => {
          setGraphStatus(status);
          handleFetchChunks().catch(() => {});
        },
      });

      if (
        finalStatus.state !== 'Failed' &&
        !finalStatus.uncertain &&
        (finalStatus.candidateStatus === 'READY' ||
          (finalStatus.state === 'Never built' && accepted.candidateSnapshotId))
      ) {
        const candidateId = finalStatus.candidateSnapshotId || accepted.candidateSnapshotId;
        finalStatus = await client.activateGraphCandidate(setId, candidateId);
      }

      setGraphStatus(finalStatus);
      await handleFetchChunks();

      if (finalStatus.state === 'Failed') {
        message.error(finalStatus.error?.message ?? 'Trích xuất đồ thị thất bại.');
      } else if (finalStatus.candidateStatus === 'READY') {
        message.success('Hoàn thành trích xuất và cập nhật đồ thị tri thức.');
      } else {
        message.info(
          finalStatus.progress?.stageMessage ??
            'Đã xử lý xong các phần đã chọn. Vẫn còn phần chờ xử lý.'
        );
      }
    } catch (err: any) {
      message.error(err instanceof Error ? err.message : 'Thao tác thất bại.');
    } finally {
      setRebuilding(false);
    }
  };

  const handleRefreshStatus = async () => {
    if (!client) return;
    setGraphLoading(true);
    setConnectivityUncertain(false);
    try {
      let res = await client.getGraphStatus(setId);
      if (res.state === 'Never built' && res.candidateStatus === 'READY' && res.candidateSnapshotId) {
        res = await client.activateGraphCandidate(setId, res.candidateSnapshotId);
      }
      setGraphStatus(res);
      setOffline(false);
    } catch (err: any) {
      if (err?.code === 'NETWORK_ERROR') {
        setConnectivityUncertain(true);
        setOffline(true);
      } else {
        message.error('Không thể kiểm tra trạng thái đồ thị.');
      }
    } finally {
      setGraphLoading(false);
    }
  };

  const openDeleteModal = useCallback(() => setDeleteOpen(true), []);
  const handleCloseDelete = useCallback(() => setDeleteOpen(false), []);

  const [docQuery, setDocQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PublishPrimaryState | undefined>(undefined);
  const [sortKey, setSortKey] = useState<'updated' | 'name'>('updated');
  const [selectedDocId, setSelectedDocId] = useState<string | undefined>(undefined);
  const [configOpen, setConfigOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSelection, setPickerSelection] = useState<string[]>([]);
  const [pickerQuery, setPickerQuery] = useState('');
  const [renameTarget, setRenameTarget] = useState<DocumentRow | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const { modal: confirmModal, contextHolder: confirmContextHolder } = useTaskMateModal();
  const openTab = useLayoutStore((state) => state.openTab);
  const rootRef = useRef<HTMLDivElement>(null);
  const [detailWidth, setDetailWidth] = useState(0);

  const handleQuickEdit = useCallback((row: DocumentRow) => {
    openTab({
      id: `doc-${row.id}`,
      title: row.title,
      viewType: 'notes',
      closable: true,
      params: { doc: row.id },
    });
  }, [openTab]);

  const openRename = useCallback((row: DocumentRow) => {
    setRenameTarget(row);
    setRenameValue(row.title);
  }, []);

  const handleRename = useCallback(async () => {
    if (!renameTarget) return;
    const title = renameValue.trim();
    if (!title) return;
    try {
      const updated = await updateNote(renameTarget.id, { title }, db);
      if (!updated) {
        message.error('Không tìm thấy tài liệu để đổi tên.');
        return;
      }
      message.success('Đã đổi tên tài liệu');
      setRenameTarget(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Không thể đổi tên tài liệu');
    }
  }, [db, message, renameTarget, renameValue]);

  const handleCopyPath = useCallback((row: DocumentRow) => {
    if (!navigator.clipboard?.writeText) {
      message.error('Trình duyệt không hỗ trợ sao chép đường dẫn.');
      return;
    }
    navigator.clipboard.writeText(row.path)
      .then(() => message.success('Đã sao chép đường dẫn'))
      .catch(() => message.error('Không thể sao chép đường dẫn'));
  }, [message]);

  const handleRemoveFromSet = useCallback((row: DocumentRow) => {
    confirmModal.confirm({
      title: 'Xoá tài liệu khỏi bộ?',
      content: `Tài liệu "${row.title}" sẽ bị gỡ khỏi bộ này. Tài liệu gốc vẫn được giữ lại.`,
      okText: 'Xoá khỏi bộ',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await updateDocumentSet(setId, { documentIds: set?.documentIds.filter((id) => id !== row.id) ?? [] }, db);
          message.success('Đã xoá tài liệu khỏi bộ');
        } catch (err) {
          message.error(err instanceof Error ? err.message : 'Không thể xoá tài liệu khỏi bộ');
        }
      },
    });
  }, [confirmModal, db, message, set?.documentIds, setId]);

  const handleMove = useCallback((row: DocumentRow, offset: -1 | 1) => {
    const currentIds = set?.documentIds ?? [];
    const index = currentIds.indexOf(row.id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= currentIds.length) return;
    const next = [...currentIds];
    [next[index], next[target]] = [next[target]!, next[index]!];
    void updatePresentationOrder(setId, next, db).catch((err) => {
      message.error(err instanceof Error ? err.message : 'Không thể sắp xếp tài liệu');
    });
  }, [db, message, set?.documentIds, setId]);

  const pickerDocs = useMemo(() => {
    const existing = new Set(set?.documentIds ?? []);
    const query = foldForSearch(pickerQuery);
    return formNotes
      .filter((note) => !existing.has(note.id))
      .filter((note) => !query || searchIncludes(note.title || '', query) || (note.tags ?? []).some((tag) => searchIncludes(tag, query)));
  }, [formNotes, pickerQuery, set?.documentIds]);

  const openPicker = useCallback(() => {
    setPickerSelection([]);
    setPickerQuery('');
    setPickerOpen(true);
  }, []);

  const handleAddDocuments = useCallback(() => {
    const existing = set?.documentIds ?? [];
    const added = pickerDocs.filter((note) => pickerSelection.includes(note.id)).map((note) => note.id);
    const nextIds = [...existing, ...added.filter((id) => !existing.includes(id))];
    if (nextIds.length === existing.length) {
      setPickerOpen(false);
      return;
    }
    void updateDocumentSet(setId, { documentIds: nextIds }, db)
      .then(() => {
        setPickerOpen(false);
        setPickerSelection([]);
        setPickerQuery('');
        message.success('Đã thêm tài liệu vào bộ');
      })
      .catch((err) => {
        message.error(err instanceof Error ? err.message : 'Không thể thêm tài liệu vào bộ');
      });
  }, [db, message, pickerDocs, pickerSelection, set?.documentIds, setId]);

  const rowActions = useMemo<DocumentRowActions>(() => ({
    onQuickEdit: handleQuickEdit,
    onRename: openRename,
    onCopyPath: handleCopyPath,
    onRemove: handleRemoveFromSet,
    onMoveUp: (row) => handleMove(row, -1),
    onMoveDown: (row) => handleMove(row, 1),
  }), [handleQuickEdit, openRename, handleCopyPath, handleRemoveFromSet, handleMove]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(() => setDetailWidth(root.clientWidth));
    observer.observe(root);
    setDetailWidth(root.clientWidth);
    return () => observer.disconnect();
  // `set` arrives from a live query: the first render hits `if (!set)` before rootRef is attached,
  // so re-run once the id appears (otherwise ResizeObserver is never registered).
  }, [set?.id]);

  const publishingDocIds = useMemo(() => {
    const attempt = publishData.attempts.find((item) => item.status === 'Publishing');
    return new Set((attempt?.submittedDocuments ?? []).map((item) => item.documentId));
  }, [publishData.attempts]);

  const publishedById = useMemo(
    () => new Map(publishData.publishedDocuments.map((item) => [item.documentId, item])),
    [publishData.publishedDocuments]
  );

  const rows = useMemo<DocumentRow[]>(() => {
    if (!set) return [];
    const notesById = new Map(allNotes.map((note) => [note.id, note]));
    const encoder = new TextEncoder();
    const orderedIds = set.documentIds;
    return documents.map((note, index) => {
      const orderIndex = orderedIds.indexOf(note.id);
      const pathTitles: string[] = [];
      let parentId = note.parentId;
      for (let depth = 0; parentId && depth < 20; depth += 1) {
        const parent = notesById.get(parentId);
        if (!parent) break;
        pathTitles.unshift(parent.title || 'Không tiêu đề');
        parentId = parent.parentId;
      }
      const published = publishedById.get(note.id);
      const status: PublishPrimaryState = publishingDocIds.has(note.id)
        ? 'Publishing'
        : !published
          ? 'Never published'
          : noteHashes[note.id] !== published.publishedContentHash
            ? 'Local changes'
            : 'In sync';
      return {
        key: note.id,
        id: note.id,
        no: index + 1,
        canMoveUp: orderIndex > 0,
        canMoveDown: orderIndex >= 0 && orderIndex < orderedIds.length - 1,
        title: note.title || 'Không tiêu đề',
        path: pathTitles.join(' / '),
        sizeBytes: encoder.encode(note.body).length,
        updatedAt: note.updatedAt,
        status,
      };
    });
  }, [set, documents, allNotes, noteHashes, publishedById, publishingDocIds]);

  const filteredRows = useMemo(() => {
    const query = foldForSearch(docQuery);
    return rows
      .filter((row) => {
        if (statusFilter && row.status !== statusFilter) return false;
        return !query || searchIncludes(`${row.title} ${row.path}`, query);
      })
      .sort((a, b) => sortKey === 'name'
        ? a.title.localeCompare(b.title, 'vi')
        : Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.no - a.no);
  }, [rows, docQuery, statusFilter, sortKey]);

  const selectedDoc = rows.find((row) => row.id === selectedDocId);

  if (!set) {
    return (
      <div style={{ padding: 24 }}>
        <Empty
          description="Không tìm thấy bộ tài liệu. Bộ tài liệu có thể đã bị xóa hoặc chưa được đồng bộ cục bộ."
        />
      </div>
    );
  }

  const documentTitles = Object.fromEntries(allNotes.map((note) => [note.id, note.title || 'Không tiêu đề']));

  // D-18: rebuild only when a published snapshot exists, daemon reachable, no build in progress.
  const hasPublishedSnapshot = state === 'In sync' || state === 'Local changes' || state === 'Warning';
  const isBuilding = rebuilding || graphStatus?.state === 'Building';
  const rebuildDisabled = !hasPublishedSnapshot || !configured || isBuilding || !client;
  const currentGraphState = graphStatus?.state ?? 'Never built';
  const currentGraphUi = GRAPH_STATE_UI[currentGraphState];

  return (
    <div
      ref={rootRef}
      data-testid="doc-set-detail"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minWidth: 0, minHeight: 0, gap: 'var(--gap-8)', overflow: 'hidden' }}
    >
      <div style={{ flexShrink: 0 }}>
        <Title level={4} style={{ margin: 0, fontSize: 20 }}>
          {set.name}
        </Title>
        {set.description ? (
          <Paragraph type="secondary" style={{ margin: '4px 0 0' }}>
            {set.description}
          </Paragraph>
        ) : null}
        <Space className="doc-set-detail-actions" wrap size={8} style={{ marginTop: 8 }}>
          <Tooltip title={stateUi.label}>
            <Tag color={stateUi.color} icon={stateUi.icon}>{stateUi.label}</Tag>
          </Tooltip>
          {activeSummary ? <Text>{activeSummary}</Text> : null}
          <Button
            size="small"
            icon={<EditOutlined />}
            aria-label="Cấu hình bộ tài liệu"
            onClick={() => setConfigOpen((open) => !open)}
          >
            Cấu hình
          </Button>
          <Button
            size="small"
            type="primary"
            aria-label="Xem trước xuất bản"
            disabled={previewDisabled}
            loading={previewLoading}
            onClick={() => void handlePreviewDocumentSet()}
          >
            Xem trước xuất bản
          </Button>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            aria-label={`Xóa bộ tài liệu ${set.name}`}
            onClick={openDeleteModal}
          >
            Xóa bộ tài liệu
          </Button>
        </Space>
      </div>

      <Alert
        type="info"
        showIcon
        message="Dữ liệu bộ tài liệu được đọc từ máy local (IndexedDB). Việc xóa bộ tài liệu có thể yêu cầu Knowledge Server nếu set đã được xuất bản."
        style={{ flexShrink: 0 }}
      />

      {offline && cachedAt && (
        <Alert
          type="warning"
          showIcon
          message={`Dữ liệu trạng thái gần nhất: ${cachedAt}`}
          description="Không thể tải trạng thái từ Knowledge Server. Bạn vẫn có thể chỉnh sửa và tìm kiếm tài liệu cục bộ. Kiểm tra kết nối rồi thử lại."
        />
      )}
      {!configured && (
        <Alert
          type="info"
          showIcon
          message="Chưa cấu hình Knowledge Server."
          action={<Button onClick={() => { window.location.hash = '#/settings'; }}>Mở cài đặt</Button>}
        />
      )}
      {reconciliationError && <Alert type="error" showIcon message={reconciliationError} />}
      {state === 'Publishing' && activeAttemptId && (
        <div style={{ flexShrink: 0, border: '1px solid var(--ant-color-border, #f0f0f0)', borderLeft: '3px solid var(--ant-color-primary, #2f62d8)', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 'var(--gap-12)' }}>
          <LoadingOutlined />
          <Text strong style={{ fontSize: 'var(--font-size-small)' }}>Đang kiểm tra trạng thái xuất bản</Text>
          <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>Đã gửi {publishingDocIds.size} tài liệu · đang chờ Knowledge Server xác nhận</Text>
          <Button
            size="small"
            loading={reconcilingAttemptId === activeAttemptId}
            disabled={!configured || reconcilingAttemptId === activeAttemptId}
            onClick={() => void handleReconcileAttempt()}
          >
            Kiểm tra trạng thái
          </Button>
        </div>
      )}

      {/* Docs list owns the viewport: graph/history fold into a compact pane below. */}
      <div data-testid="doc-set-documents" style={{ display: 'flex', flex: '1 1 auto', minHeight: 160, minWidth: 0, gap: 'var(--gap-12)' }}>
        <div className="doc-set-docs-list" style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 'var(--gap-8)' }}>
          <div className="doc-set-docs-toolbar" style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--gap-8)', padding: '8px 12px', borderBottom: '1px solid var(--border, var(--ant-color-border))', background: 'var(--bg-elev)' }}>
            <SearchInput
              aria-label="Tìm tài liệu trong bộ"
              placeholder="Tên hoặc đường dẫn"
              value={docQuery}
              onChange={(event) => setDocQuery(event.target.value)}
              style={{ flex: '1 1 160px', minWidth: 100, width: detailWidth >= 560 ? 200 : 'auto' }}
            />
            <Select
              aria-label="Lọc trạng thái"
              allowClear
              placeholder="Trạng thái"
              value={statusFilter}
              onChange={setStatusFilter}
              style={{ flex: '1 1 110px', minWidth: 90, width: detailWidth >= 560 ? 150 : 'auto' }}
              options={Object.keys(STATE_UI).map((value) => ({ value, label: publishStateLabel(value as PublishPrimaryState) }))}
            />
            <Select
              aria-label="Sắp xếp"
              value={sortKey}
              onChange={setSortKey}
              style={{ flex: '1 1 90px', minWidth: 80, width: detailWidth >= 560 ? 120 : 'auto' }}
              options={[{ value: 'updated', label: 'Mới nhất' }, { value: 'name', label: 'Tên' }]}
            />
            <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }} data-testid="doc-set-filter-count">{filteredRows.length} / {rows.length}</Text>
            <Button
              size="small"
              data-testid="doc-set-add-documents"
              aria-label="Thêm tài liệu"
              onClick={openPicker}
            >
              Thêm tài liệu
            </Button>
          </div>
          {detailWidth < 560 && selectedDoc ? (
            <div style={{ padding: '6px 12px', borderBottom: '1px solid var(--ant-color-border, #f0f0f0)', overflow: 'hidden' }}>
              <Text strong ellipsis style={{ fontSize: 'var(--font-size-small)' }}>{selectedDoc.title}</Text>
              <Text type="secondary" ellipsis style={{ fontSize: 'var(--font-size-xs)', display: 'block' }}>{selectedDoc.path || '—'}</Text>
            </div>
          ) : null}
          {rows.length === 0 ? (
            <Empty description="Chưa có tài liệu nào trong bộ này">
              <Button type="primary" onClick={openPicker}>Thêm tài liệu</Button>
            </Empty>
          ) : (
            <VirtualizedList
              items={filteredRows}
              estimateSize={() => DOC_ROW_HEIGHT}
              height="100%"
              style={{ flex: '1 1 auto', minHeight: 0 }}
              overscan={4}
              role="listbox"
              aria-label="Danh sách tài liệu trong bộ"
              renderItem={(row) => (
                <DocumentRowView row={row} selected={row.id === selectedDocId} onSelect={setSelectedDocId} actions={rowActions} />
              )}
            />
          )}
        </div>
        {detailWidth >= 560 ? (
          <aside className="doc-set-inspector" aria-label="Chi tiết tài liệu">
            <div className="doc-set-inspector__head">
              <Text strong>Chi tiết tài liệu</Text>
              <Button size="small" icon={<EditOutlined />} aria-label="Mở cấu hình bộ tài liệu" onClick={() => setConfigOpen(true)}>Cấu hình</Button>
            </div>
            <div className="doc-set-inspector__body">
              {selectedDoc ? (
                <>
                  <div className="doc-set-inspector__title">{selectedDoc.title}</div>
                  <div className="doc-set-inspector__path">{selectedDoc.path || '—'}</div>
                  <dl className="doc-set-inspector__kv">
                    <dt>Kích thước</dt><dd>{formatBytes(selectedDoc.sizeBytes)}</dd>
                    <dt>Cập nhật</dt><dd>{selectedDoc.updatedAt.slice(0, 10)}</dd>
                    <dt>Trạng thái</dt><dd><Tag color={STATE_UI[selectedDoc.status].color}>{STATUS_SHORT[selectedDoc.status]}</Tag></dd>
                    <dt>Bộ chứa</dt><dd>{set.name}</dd>
                    <dt>ID</dt><dd><Text copyable={{ text: selectedDoc.id }} style={{ fontSize: 'var(--font-size-xs)', wordBreak: 'break-all' }}>{selectedDoc.id}</Text></dd>
                  </dl>
                  <div className="doc-set-inspector__actions">
                    <Button size="small" icon={<EyeOutlined />} onClick={() => handleQuickEdit(selectedDoc)}>Mở tài liệu</Button>
                    <Button size="small" icon={<EditOutlined />} onClick={() => openRename(selectedDoc)}>Đổi tên</Button>
                    <Button size="small" disabled={!selectedDoc.canMoveUp} onClick={() => handleMove(selectedDoc, -1)}>Đưa lên</Button>
                    <Button size="small" disabled={!selectedDoc.canMoveDown} onClick={() => handleMove(selectedDoc, 1)}>Đưa xuống</Button>
                    <Button size="small" icon={<DeleteOutlined />} onClick={() => handleRemoveFromSet(selectedDoc)}>Xoá khỏi bộ</Button>
                  </div>
                </>
              ) : (
                <Text type="secondary">Chọn một tài liệu để xem chi tiết.</Text>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Compact graph/history pane below the doc list. */}
      <div style={{ flex: '0 1 auto', minHeight: 72, maxHeight: 260, overflowY: 'auto', borderTop: '1px solid var(--ant-color-border, #f0f0f0)' }}>
      {/* Section: Đồ thị tri thức (Knowledge Graph) */}
      <section aria-labelledby="knowledge-graph-heading">
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <Space style={{ justifyContent: 'space-between', width: '100%' }}>
            <Title level={3} id="knowledge-graph-heading" style={{ margin: 0 }}>
              <DatabaseOutlined style={{ marginRight: 8 }} />
              Đồ thị tri thức
            </Title>
            <Tooltip title={currentGraphUi.label}>
              <Tag color={currentGraphUi.color} icon={currentGraphUi.icon}>
                {currentGraphUi.label}
              </Tag>
            </Tooltip>
          </Space>

          {connectivityUncertain && (
            <Alert
              type="warning"
              showIcon
              message="Mất kết nối với Knowledge Server"
              description="Không thể đồng bộ trạng thái đồ thị mới nhất. Đồ thị đang hoạt động trước đó vẫn được bảo toàn nguyên vẹn."
            />
          )}

          {graphStatus?.state === 'Failed' && (
            <Alert
              type="error"
              showIcon
              message={graphStatus.error?.code ? `Xây dựng thất bại: ${graphStatus.error.code}` : 'Xây dựng đồ thị thất bại'}
              description={
                <Space orientation="vertical" style={{ width: '100%' }}>
                  <Text>
                    {graphStatus.error?.message ??
                      'Đồ thị tri thức chưa thể tạo. Kiểm tra tài liệu đã xuất bản hoặc LLM server rồi bấm Thử lại.'}
                  </Text>
                  {graphStatus.error?.details && (
                    <Text type="secondary" style={{ fontSize: 'var(--font-size-small)', display: 'block', wordBreak: 'break-all' }}>
                      Chi tiết: {graphStatus.error.details}
                    </Text>
                  )}
                  <Space size="small" style={{ marginTop: 4 }}>
                    <Button
                      type="primary"
                      danger
                      size="small"
                      icon={<ReloadOutlined />}
                      onClick={() => setRebuildConfirmOpen(true)}
                    >
                      Xây dựng lại toàn bộ
                    </Button>
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      onClick={() => {
                        void handleFetchChunks();
                        setChunkModalOpen(true);
                      }}
                    >
                      Chi tiết từng phần & Thử lại lỗi
                    </Button>
                  </Space>
                </Space>
              }
            />
          )}

          <Card size="small" bordered style={{ background: token.colorBgContainer }}>
            {graphLoading ? (
              <Skeleton active paragraph={{ rows: 3 }} />
            ) : (
              <Space orientation="vertical" size="small" style={{ width: '100%' }}>
                {isBuilding && (
                  <div style={{ marginBottom: token.marginXS }}>
                    <Space style={{ justifyContent: 'space-between', width: '100%', marginBottom: 4 }}>
                      <Text strong>Giai đoạn: {STAGE_LABELS[graphStatus?.currentStage ?? 'Preparing']}</Text>
                      {graphStatus?.progress?.totalChunks ? (
                        <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
                          Phần: {graphStatus.progress.processedChunks}/{graphStatus.progress.totalChunks}
                        </Text>
                      ) : (
                        <Text type="secondary">Đang khởi tạo...</Text>
                      )}
                    </Space>
                    <Progress
                      percent={graphStatus?.progress?.percent ?? STAGE_PROGRESS[graphStatus?.currentStage ?? 'Preparing']}
                      status="active"
                      size="small"
                    />
                    {graphStatus?.progress?.stageMessage && (
                      <Text type="secondary" style={{ fontSize: 'var(--font-size-small)', display: 'block', marginTop: 2 }}>
                        {graphStatus.progress.stageMessage}
                      </Text>
                    )}
                    <Text type="secondary" style={{ fontSize: 'var(--font-size-xs)', display: 'block', marginTop: 4, color: token.colorTextTertiary }}>
                      Đồ thị đang hoạt động trước đó vẫn khả dụng cho đến khi ứng viên hoàn tất.
                    </Text>
                  </div>
                )}

                <Descriptions size="small" column={1}>
                  <DescriptionsItem label="Snapshot đồ thị">
                    {graphStatus?.activeGraphSnapshotId ? (
                      <Text code copyable={{ text: graphStatus.activeGraphSnapshotId }}>
                        {graphStatus.activeGraphSnapshotId.slice(0, 8)}...
                      </Text>
                    ) : (
                      <Text type="secondary">Chưa có</Text>
                    )}
                  </DescriptionsItem>
                  <DescriptionsItem label="Phiên bản Ontology">
                    <Text code>{graphStatus?.ontologyVersion ?? '2026.10.1'}</Text>
                  </DescriptionsItem>
                  {graphStatus?.activatedAt && (
                    <DescriptionsItem label="Kích hoạt lúc">
                      <Text>{new Date(graphStatus.activatedAt).toLocaleString()}</Text>
                    </DescriptionsItem>
                  )}
                </Descriptions>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--gap-8)', marginTop: 4 }}>
                  <Statistic title="Thực thể" value={graphStatus?.nodeCount ?? 0} />
                  <Statistic title="Sự kiện" value={graphStatus?.factCount ?? 0} />
                  <Statistic title="Dẫn chứng" value={graphStatus?.evidenceCount ?? 0} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 'var(--gap-8)' }}>
                  <Statistic
                    title="Mâu thuẫn"
                    value={graphStatus?.conflictCount ?? 0}
                    valueStyle={{ color: (graphStatus?.conflictCount ?? 0) > 0 ? token.colorError : undefined }}
                  />
                  <Statistic
                    title="Cách ly"
                    value={graphStatus?.quarantineCount ?? 0}
                    valueStyle={{ color: (graphStatus?.quarantineCount ?? 0) > 0 ? token.colorWarning : undefined }}
                  />
                </div>
              </Space>
            )}
          </Card>

          <Space wrap>
            <Button
              type="primary"
              icon={<ReloadOutlined />}
              loading={isBuilding}
              disabled={rebuildDisabled}
              onClick={() => setRebuildConfirmOpen(true)}
            >
              {isBuilding ? 'Đang xây dựng đồ thị' : 'Xây dựng lại đồ thị'}
            </Button>
            <Button
              icon={<EyeOutlined />}
              disabled={!graphStatus?.activeGraphSnapshotId}
              onClick={() => setEvidenceDrawerOpen(true)}
            >
              Xem bằng chứng
            </Button>
            <Button icon={<ReloadOutlined />} disabled={!configured} onClick={() => void handleRefreshStatus()}>
              Kiểm tra trạng thái
            </Button>
            <Button
              icon={<DatabaseOutlined />}
              disabled={!configured}
              onClick={() => {
                void handleFetchChunks();
                setChunkModalOpen(true);
              }}
            >
              Tiến trình từng phần
            </Button>
          </Space>
        </Space>
      </section>

      <section aria-labelledby="attempt-history-heading">
        <Title level={3} id="attempt-history-heading">Lịch sử xuất bản</Title>
        <AttemptHistoryList attempts={publishData.attempts} />
      </section>
      </div>

      {confirmContextHolder}

      <Modal
        className="doc-set-config-modal"
        open={configOpen}
        title="Cấu hình bộ tài liệu"
        width={620}
        onCancel={() => setConfigOpen(false)}
        footer={null}
      >
        <DocumentSetForm
          notes={formNotes}
          initialSet={set}
          availableSets={allSets.filter((candidate) => candidate.id !== set.id)}
          onSave={(value) => void handleSaveDocumentSet(value)}
        />
      </Modal>

      <Modal
        title="Chọn tài liệu"
        open={pickerOpen}
        okText="Thêm"
        cancelText="Hủy"
        width={600}
        onCancel={() => setPickerOpen(false)}
        onOk={() => void handleAddDocuments()}
      >
        <SearchInput
          aria-label="Tìm tài liệu để thêm"
          placeholder="Tìm theo tiêu đề, hashtag..."
          style={{ marginBottom: token.marginSM }}
          value={pickerQuery}
          onChange={(e) => setPickerQuery(e.target.value)}
        />
        {pickerDocs.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--fg-secondary)', padding: 24 }}>
            Không tìm thấy tài liệu phù hợp
          </div>
        ) : (
          <VirtualizedList
            items={pickerDocs}
            height={320}
            estimateSize={() => 36}
            overscan={4}
            role="group"
            aria-label="Danh sách tài liệu để chọn"
            renderItem={(note) => {
              const notesById = new Map(allNotes.map((item) => [item.id, item]));
              const pathTitles: string[] = [];
              let parentId = note.parentId;
              for (let depth = 0; parentId && depth < 20; depth += 1) {
                const parent = notesById.get(parentId);
                if (!parent) break;
                pathTitles.unshift(parent.title || 'Thư mục không tên');
                parentId = parent.parentId;
              }
              return (
                <div className="doc-set-pick-row">
                  <Checkbox
                    aria-label={note.title || 'Tài liệu không tên'}
                    checked={pickerSelection.includes(note.id)}
                    onChange={(e) => setPickerSelection((current) =>
                      e.target.checked ? [...current, note.id] : current.filter((id) => id !== note.id)
                    )}
                  >
                    {note.title || 'Tài liệu không tên'}
                  </Checkbox>
                  <Text type="secondary" ellipsis style={{ minWidth: 0 }}>{pathTitles.join(' / ')}</Text>
                </div>
              );
            }}
          />
        )}
      </Modal>

      <Modal
        open={renameTarget !== null}
        title="Đổi tên tài liệu"
        width={420}
        onCancel={() => setRenameTarget(null)}
        onOk={() => void handleRename()}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Input
          aria-label="Tên tài liệu"
          value={renameValue}
          maxLength={200}
          onChange={(event) => setRenameValue(event.target.value)}
          onPressEnter={() => void handleRename()}
        />
      </Modal>

      {/* Confirmation modal before rebuild per D-21 */}
      <Modal
        open={rebuildConfirmOpen}
        title="Xác nhận xây dựng lại đồ thị tri thức"
        onCancel={() => setRebuildConfirmOpen(false)}
        onOk={() => void handleTriggerRebuild()}
        okText="Bắt đầu xây dựng"
        cancelText="Hủy"
      >
        <Space orientation="vertical" size="small" style={{ width: '100%' }}>
          <Paragraph>
            Hành động này sẽ kích hoạt quá trình trích xuất và tổng hợp toàn bộ tri thức từ bản chụp Markdown đã xuất bản gần nhất trên Knowledge Server.
          </Paragraph>
          <Alert
            type="info"
            showIcon
            message="Tính toàn vẹn và nguyên tử"
            description="Đồ thị mới được xây dựng trong một ứng viên riêng biệt. Đồ thị đang hoạt động hiện tại sẽ được giữ nguyên vẹn và chỉ được thay thế khi ứng viên hoàn tất thành công 100%."
          />
        </Space>
      </Modal>

      <GraphEvidenceDrawer
        open={evidenceDrawerOpen}
        setId={set.id}
        setName={set.name}
        {...(client ? { client } : {})}
        onClose={() => setEvidenceDrawerOpen(false)}
      />

      <DocumentSetDeleteDialog
        open={deleteOpen}
        set={set}
        database={db}
        {...(client ? { client } : {})}
        published={published}
        onClose={handleCloseDelete}
      />

      {/* Granular Chunk Progress & Selective Retry Modal */}
      <Modal
        open={chunkModalOpen}
        title="Tiến trình trích xuất từng phần (Chunks)"
        width={850}
        onCancel={() => setChunkModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setChunkModalOpen(false)}>Đóng</Button>,
          <Button key="refresh" icon={<ReloadOutlined />} loading={chunkLoading} onClick={() => void handleFetchChunks()}>
            Làm mới
          </Button>,
          <Button
            key="runPending"
            type="primary"
            icon={<PlayCircleOutlined />}
            loading={rebuilding}
            disabled={!chunkData || chunkData.pending === 0}
            onClick={() => void handleRetrySelectiveChunks({ mode: 'pending' })}
          >
            Chạy các phần chờ xử lý ({chunkData?.pending ?? 0})
          </Button>,
          <Button
            key="retryFailed"
            type="primary"
            danger
            icon={<ReloadOutlined />}
            loading={rebuilding}
            disabled={!chunkData || chunkData.failed === 0}
            onClick={() => void handleRetrySelectiveChunks({ mode: 'failed' })}
          >
            Thử lại tất cả phần lỗi ({chunkData?.failed ?? 0})
          </Button>,
        ]}
      >
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          {chunkData && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 'var(--gap-8)' }}>
              <Statistic title="Tổng số phần" value={chunkData.total} />
              <Statistic title="Thành công" value={chunkData.success} valueStyle={{ color: token.colorSuccess }} />
              <Statistic
                title="Thất bại"
                value={chunkData.failed}
                valueStyle={{ color: chunkData.failed > 0 ? token.colorError : undefined }}
              />
              <Statistic title="Đang xử lý" value={chunkData.extracting} valueStyle={{ color: token.colorPrimary }} />
              <Statistic title="Chờ xử lý" value={chunkData.pending} />
            </div>
          )}

          <Table<ChunkStatusItem>
            size="small"
            rowKey="chunkId"
            loading={chunkLoading}
            dataSource={chunkData?.chunks ?? []}
            pagination={{ pageSize: 8 }}
            columns={[
              { title: 'Tài liệu', dataIndex: 'documentTitle', key: 'documentTitle', ellipsis: true },
              {
                title: 'Phần',
                key: 'chunkIndex',
                width: 90,
                render: (_, r) => `${r.chunkIndex + 1}/${r.totalChunksInDoc}`,
              },
              {
                title: 'Trạng thái',
                key: 'status',
                width: 140,
                render: (_, r) => {
                  if (r.status === 'SUCCESS') {
                    return <Tag color="success">Thành công ({r.nodesCount}E / {r.factsCount}R)</Tag>;
                  }
                  if (r.status === 'FAILED') {
                    return (
                      <Tooltip title={r.error ?? 'Lỗi không xác định'}>
                        <Tag color="error">Thất bại</Tag>
                      </Tooltip>
                    );
                  }
                  if (r.status === 'EXTRACTING') {
                    return <Tag color="processing" icon={<LoadingOutlined spin />}>Đang gọi LLM</Tag>;
                  }
                  return <Tag color="default">Chờ xử lý</Tag>;
                },
              },
              {
                title: 'Chi tiết / Lỗi',
                dataIndex: 'error',
                key: 'error',
                ellipsis: true,
                render: (text) =>
                  text ? (
                    <Text type="danger" style={{ fontSize: 'var(--font-size-small)' }}>{text}</Text>
                  ) : (
                    <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>-</Text>
                  ),
              },
              {
                title: 'Thao tác',
                key: 'action',
                width: 120,
                render: (_, r) => {
                  if (r.status === 'FAILED' || r.status === 'PENDING') {
                    return (
                      <Button
                        size="small"
                        type="link"
                        danger={r.status === 'FAILED'}
                        loading={rebuilding && retryingChunkId === r.chunkId}
                        onClick={() => {
                          setRetryingChunkId(r.chunkId);
                          void handleRetrySelectiveChunks([r.chunkId]).finally(() => setRetryingChunkId(null));
                        }}
                      >
                        {r.status === 'FAILED' ? 'Thử lại' : 'Chạy ngay'}
                      </Button>
                    );
                  }
                  return null;
                },
              },
            ]}
          />
        </Space>
      </Modal>

      {previewSession && preview && (
        <PublishPreviewModal
          open={previewModalOpen}
          preview={preview}
          session={previewSession}
          documentTitles={documentTitles}
          onClose={() => {
            setPreviewModalOpen(false);
            setPreviewSession(null);
            setPreview(null);
          }}
        />
      )}
    </div>
  );
}

export default DocumentSetDetail;
