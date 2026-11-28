// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { TaskPlannerDatabase } from '../../src/db';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentSetForm, snapshotFolderMembers } from '../../src/components/knowledge/DocumentSetForm';
import { AttemptHistoryList } from '../../src/components/knowledge/AttemptHistoryList';
import { DocumentSetDetail, publishStateLabel } from '../../src/workbench/DocumentSetDetail';
import { computeSha256, normalizeMarkdownForHash } from '../../src/db/repositories/documentSetRepo';
import { PublishPreviewModal } from '../../src/components/knowledge/PublishPreviewModal';
import { PublishProgressPanel } from '../../src/components/knowledge/PublishProgressPanel';
import type { ChangePreview } from '../../src/services/knowledge/changePreview';
import type { DlpFinding } from '../../src/types/dlp';
import type { DocumentSet, Note, PublishAttemptCache, PublishPrimaryState } from '../../src/types/models';

const NOW = '2026-10-08T08:00:00.000Z';

function note(id: string, title: string, parentId?: string): Note {
  return {
    id,
    type: 'document',
    ...(parentId ? { parentId } : {}),
    title,
    body: `# ${title}`,
    tags: [],
    isPinned: false,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const notes = [note('doc-a', 'Alpha', 'folder-a'), note('doc-b', 'Beta', 'folder-a'), note('doc-c', 'Gamma')];
const documentSet: DocumentSet = {
  id: 'set-a',
  name: 'Bộ nghiệp vụ',
  documentIds: ['doc-a', 'doc-b'],
  createdAt: NOW,
  updatedAt: NOW,
};

/** Seed a fresh DB for a tab render; mirrors DocumentSetDetailPublished.test.tsx. */
/** hashes: documentId -> 'match' (current body hash) or any other literal (stale). */
async function seedTabDb(options: {
  set?: DocumentSet;
  notes?: Note[];
  attempts?: PublishAttemptCache[];
  hashes?: Record<string, string>;
} = {}) {
  const database = new TaskPlannerDatabase(`pub-flow-${crypto.randomUUID()}`);
  await database.open();
  await database.documentSets.add(options.set ?? documentSet);
  const seededNotes = options.notes ?? notes;
  for (const note of seededNotes) await database.notes.add(note);
  for (const attempt of options.attempts ?? []) await database.publishAttempts.add(attempt);
  const bodyHashById = new Map(
    await Promise.all(seededNotes.map(async (n) => [n.id, await computeSha256(normalizeMarkdownForHash(n.body))] as const))
  );
  for (const [documentId, marker] of Object.entries(options.hashes ?? {})) {
    await database.publishedDocuments.add({
      setId: (options.set ?? documentSet).id,
      documentId,
      lastKnownRemoteAt: NOW,
      publishedContentHash: marker === 'match' ? (bodyHashById.get(documentId) ?? marker) : marker,
      lastPrimaryState: 'In sync',
    });
  }
  return database;
}

async function renderTab(database: TaskPlannerDatabase, props: Partial<Parameters<typeof DocumentSetDetail>[0]> = {}) {
  await act(async () => {
    render(<DocumentSetDetail setId="set-a" db={database} {...props} />);
  });
  await screen.findByTestId('doc-set-detail');
  // Live queries are async; flush microtasks so state derived from Dexie is settled.
  await act(async () => { await Promise.resolve(); });
}

describe('document-set management', () => {
  it('creates trimmed names from empty, folder snapshot, or manual ordered members', () => {
    expect(snapshotFolderMembers(notes, 'folder-a')).toEqual(['doc-a', 'doc-b']);
    const onSave = vi.fn();
    const { rerender } = render(
      <DocumentSetForm notes={notes} currentFolderId="folder-a" onSave={onSave} />
    );

    fireEvent.change(screen.getByLabelText('Tên bộ tài liệu'), { target: { value: `  ${'x'.repeat(125)}  ` } });
    fireEvent.click(screen.getByRole('radio', { name: 'Từ thư mục hiện tại' }));
    expect(screen.getByText('Tài liệu thêm hoặc di chuyển sau này không tự thay đổi bộ này.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'x'.repeat(120), documentIds: ['doc-a', 'doc-b'] })
    );

    rerender(<DocumentSetForm key="empty" notes={notes} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Tên bộ tài liệu'), { target: { value: 'Bộ trống' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Bộ trống' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Bộ trống', documentIds: [] })
    );
  });

  it('adds, removes, and reorders members with labeled controls; save never publishes', () => {
    const onSave = vi.fn();
    const onPublish = vi.fn();
    render(
      <DocumentSetForm
        notes={notes}
        initialSet={documentSet}
        onSave={onSave}
        onPublish={onPublish}
      />
    );

    const beta = screen.getByTestId('member-doc-b');
    fireEvent.click(within(beta).getByRole('button', { name: 'Đưa lên' }));
    fireEvent.click(within(screen.getByTestId('member-doc-a')).getByRole('button', { name: 'Gỡ Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm tài liệu' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Gamma/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Xong' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Bộ nghiệp vụ', documentIds: ['doc-b', 'doc-c'] })
    );
    expect(onPublish).not.toHaveBeenCalled();
  });

  it('renders exact six states, cached offline copy, active summary, and newest 10 safe attempts', async () => {
    const states: PublishPrimaryState[] = ['Never published', 'In sync', 'Local changes', 'Publishing', 'Warning', 'Failed'];
    expect(states.map(publishStateLabel)).toEqual([
      'Chưa xuất bản',
      'Đã đồng bộ',
      'Có thay đổi cục bộ',
      'Đang xuất bản',
      'Cảnh báo',
      'Thất bại',
    ]);
    const attempts: PublishAttemptCache[] = Array.from({ length: 11 }, (_, index) => ({
      id: `attempt-${index}`,
      setId: 'set-a',
      startedAt: new Date(Date.parse(NOW) + index * 1000).toISOString(),
      completedAt: NOW,
      durationMs: 1000,
      status: index === 10 ? 'Failed' : 'In sync',
      addedCount: 1,
      changedCount: 2,
      removedCount: 3,
      unchangedCount: 4,
      warningCount: 5,
      errorCode: 'SAFE_CODE',
      errorMessage: 'Chia nhỏ tài liệu rồi thử lại.',
    }));
    render(<AttemptHistoryList attempts={attempts} />);
    expect(screen.getAllByTestId('attempt-history-item')).toHaveLength(10);
    expect(screen.getAllByText(/SAFE_CODE/)).toHaveLength(10);
    expect(screen.queryByText('attempt-0')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('# Alpha');
    cleanup();

    const publishing: PublishAttemptCache = {
      id: 'attempt-publishing', setId: 'set-a', startedAt: new Date(Date.parse(NOW) + 20000).toISOString(),
      status: 'Publishing', addedCount: 0, changedCount: 0, removedCount: 0, unchangedCount: 0, warningCount: 0,
    };
    const database = await seedTabDb({
      attempts: [...attempts, publishing],
      hashes: { 'doc-a': 'match', 'doc-b': 'match' },
    });
    const offlineClient = {
      getGraphStatus: vi.fn().mockRejectedValue(Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' })),
    };
    await renderTab(database, { setId: 'set-a', configured: true, knowledgeClient: offlineClient as never });
    expect(screen.getByText('Đang xuất bản')).toBeInTheDocument();
    expect(screen.getByText('2 tài liệu trong ảnh chụp đang hoạt động')).toBeInTheDocument();
    expect(await screen.findByText(`Dữ liệu trạng thái gần nhất: ${NOW}`)).toBeInTheDocument();
    database.close();
  });

  it('derives each tab detail from its own set state', async () => {
    // Exact matching hashes -> In sync for set-a's tab.
    const syncedDb = await seedTabDb({
      attempts: [],
      hashes: { 'doc-a': 'match', 'doc-b': 'match' },
    });
    await renderTab(syncedDb, { setId: 'set-a', configured: true });
    expect(screen.getByText('Đã đồng bộ')).toBeInTheDocument();
    cleanup();
    syncedDb.close();

    // A stale hash for the same set -> Local changes for that set's tab, not another's.
    const staleDb = await seedTabDb({
      attempts: [],
      hashes: { 'doc-a': 'match', 'doc-b': 'stale-hash' },
    });
    await renderTab(staleDb, { setId: 'set-a', configured: true });
    expect(screen.getByText('Có thay đổi cục bộ')).toBeInTheDocument();
    staleDb.close();
  });

  it('opens doc row menu on right-click and renames without selecting the row', async () => {
    const database = await seedTabDb();
    await renderTab(database, { configured: false });

    const row = screen.getByTestId('doc-row-doc-a');
    fireEvent.contextMenu(row, { clientX: 120, clientY: 140 });

    expect(screen.getByText('Sửa nhanh')).toBeInTheDocument();
    expect(screen.getByText('Đổi tên')).toBeInTheDocument();
    expect(screen.getByText('Sao chép đường dẫn')).toBeInTheDocument();
    expect(screen.getByText('Xoá khỏi bộ')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Đổi tên'));
    await waitFor(() => expect(screen.getByLabelText('Tên tài liệu')).toHaveValue('Alpha'));
    database.close();
  });

  it('offers retained-attempt reconciliation for Publishing state', async () => {
    const attemptId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const database = await seedTabDb({
      attempts: [{
        id: attemptId, setId: 'set-a', startedAt: NOW, status: 'Publishing',
        addedCount: 1, changedCount: 0, removedCount: 0, unchangedCount: 0, warningCount: 0,
        submittedDocuments: [{ documentId: 'doc-a', submittedContentHash: 'a'.repeat(64) }],
      }],
    });
    const pollAttempt = vi.fn().mockResolvedValue({ attemptId, setId: 'set-a', status: 'In sync', uncertain: false });
    const client = { getGraphStatus: vi.fn().mockResolvedValue({ state: 'Never built' }), pollAttempt };
    await renderTab(database, { setId: 'set-a', configured: true, knowledgeClient: client as never });

    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra trạng thái' }));
    await waitFor(() => expect(pollAttempt).toHaveBeenCalledWith(attemptId, expect.anything()));
    database.close();
  });

  it('keeps local metadata when remote purge fails', async () => {
    const database = await seedTabDb({
      hashes: { 'doc-a': 'match', 'doc-b': 'match' },
    });
    const client = {
      getGraphStatus: vi.fn().mockResolvedValue({ state: 'Never built' }),
      purgeDocumentSet: vi.fn().mockRejectedValue(new Error('daemon unavailable')),
    };

    await renderTab(database, { setId: 'set-a', configured: true, knowledgeClient: client as never });

    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ tài liệu Bộ nghiệp vụ' }));
    expect(await screen.findByText(/Xác nhận xóa bộ tài liệu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa toàn bộ (Cục bộ & Remote)' }));

    await waitFor(() => expect(client.purgeDocumentSet).toHaveBeenCalledWith('set-a'));
    expect(await database.documentSets.get('set-a')).toEqual(documentSet);
    database.close();
  });

  it('disables preview for empty, invalid config, or active same-set attempt while edits stay enabled', async () => {
    // Empty set -> preview disabled, edit enabled.
    const emptyDb = await seedTabDb({ set: { ...documentSet, documentIds: [] } });
    await renderTab(emptyDb, { setId: 'set-a', configured: true });
    expect(screen.getByRole('button', { name: 'Xem trước xuất bản' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cấu hình bộ tài liệu' }));
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled();
    cleanup();
    emptyDb.close();

    // Unconfigured -> warning + disabled preview.
    const db2 = await seedTabDb();
    await renderTab(db2, { setId: 'set-a', configured: false });
    expect(screen.getByText('Chưa cấu hình Knowledge Server.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xem trước xuất bản' })).toBeDisabled();
    cleanup();
    db2.close();

    // Publishing attempt on this set -> disabled preview, edits still enabled.
    const db3 = await seedTabDb({
      attempts: [{
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', setId: 'set-a', startedAt: NOW,
        status: 'Publishing', addedCount: 0, changedCount: 0, removedCount: 0, unchangedCount: 0, warningCount: 0,
      }],
    });
    await renderTab(db3, { setId: 'set-a', configured: true });
    expect(screen.getByRole('button', { name: 'Xem trước xuất bản' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cấu hình bộ tài liệu' }));
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled();
    db3.close();
  }, 30000);
});

function previewWithRemoval(): ChangePreview {
  return {
    setId: 'set-a',
    documents: [
      { documentId: 'doc-a', title: 'Alpha', classification: 'added', currentHash: 'a'.repeat(64) },
      { documentId: 'doc-b', title: 'Beta', classification: 'removed', previousHash: 'b'.repeat(64) },
    ],
    chunks: [
      {
        documentId: 'doc-a', classification: 'added', moved: false,
        current: {
          occurrenceId: 'occ-a', chunkKey: 'chunk-a', contentHash: 'c'.repeat(64), headingPath: ['Alpha'], chunkIndex: 0,
          startLine: 1, endLine: 2, startOffset: 0, endOffset: 9, rawContent: '# Alpha',
        },
      },
      {
        documentId: 'doc-b', classification: 'removed', moved: false,
        previous: {
          occurrenceId: 'occ-b', chunkKey: 'chunk-b', contentHash: 'd'.repeat(64), headingPath: ['Beta'], chunkIndex: 0,
          startLine: 1, endLine: 2, startOffset: 0, endOffset: 8,
        },
      },
    ],
    counts: {
      documentsAdded: 1, documentsChanged: 0, documentsRemoved: 1, documentsUnchanged: 0,
      chunksAdded: 1, chunksChanged: 0, chunksRemoved: 1, chunksUnchanged: 0,
    },
    hasRemovals: true,
    snapshot: { setId: 'set-a', setName: 'Bộ nghiệp vụ', chunkingPolicyVersion: '2026.10.1', documents: [] },
  };
}

const finding: DlpFinding = {
  id: 'finding-a', category: 'PAN', documentId: 'doc-a', fieldType: 'doc_body', line: 2, column: 5,
  startOffset: 10, endOffset: 26, maskedContext: '411111******1111',
};

describe('guarded publish UI', () => {
  it('shows exact document and nested chunk deltas before scan with zero request', () => {
    const session = {
      confirmRemoval: vi.fn(), cancelRemoval: vi.fn(), scan: vi.fn(), confirmFindings: vi.fn(),
      submitConfirmedAttempt: vi.fn(), closePreview: vi.fn(),
    };
    render(<PublishPreviewModal open preview={previewWithRemoval()} session={session as never} onClose={vi.fn()} />);
    expect(screen.getByText('Xem trước thay đổi')).toBeInTheDocument();
    for (const label of ['Thêm', 'Thay đổi', 'Gỡ khỏi máy chủ', 'Không đổi']) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getByText(/Chunk: Thêm/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Gỡ khỏi máy chủ' }));
    expect(screen.getByText('Tài liệu cục bộ vẫn được giữ nguyên.')).toBeInTheDocument();
    expect(screen.getByText(/Chunk: Gỡ khỏi máy chủ/)).toBeInTheDocument();
    expect(session.scan).not.toHaveBeenCalled();
    expect(session.submitConfirmedAttempt).not.toHaveBeenCalled();
  });

  it('publishes immediately without DLP or removal consent', async () => {
    const session = {
      confirmRemoval: vi.fn(), cancelRemoval: vi.fn(), scan: vi.fn(async () => []),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-a' })),
      submitConfirmedAttempt: vi.fn(async () => ({ status: 'Publishing', attemptId: 'attempt-a' })),
      pollAcceptedAttempt: vi.fn(async () => null), closePreview: vi.fn(),
    };
    render(<PublishPreviewModal open preview={previewWithRemoval()} session={session as never} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));
    await waitFor(() => expect(session.submitConfirmedAttempt).toHaveBeenCalled());
    expect(session.confirmRemoval).toHaveBeenCalled();
    expect(session.confirmFindings).toHaveBeenCalledWith(true);
  });

  it('does not render DLP findings or consent controls', () => {
    const session = {
      confirmRemoval: vi.fn(), cancelRemoval: vi.fn(), scan: vi.fn(async () => [finding]),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-a' })), submitConfirmedAttempt: vi.fn(), closePreview: vi.fn(),
    };
    render(<PublishPreviewModal open preview={{ ...previewWithRemoval(), hasRemovals: false }} session={session as never} onClose={vi.fn()} />);
    expect(screen.queryByText('Phát hiện dữ liệu có thể nhạy cảm')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất bản ngay' })).toBeEnabled();
  });

  it('cancels before POST and accepted state offers close only', () => {
    const session = {
      confirmRemoval: vi.fn(), cancelRemoval: vi.fn(), scan: vi.fn(), confirmFindings: vi.fn(),
      submitConfirmedAttempt: vi.fn(), closePreview: vi.fn(),
    };
    const onAnnounce = vi.fn();
    const { unmount } = render(<PublishPreviewModal open preview={previewWithRemoval()} session={session as never} onClose={vi.fn()} onAnnounce={onAnnounce} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(session.submitConfirmedAttempt).not.toHaveBeenCalled();
    expect(onAnnounce).toHaveBeenCalledWith('Đã hủy xuất bản. Không có nội dung tài liệu nào được gửi.');
    unmount();

    render(<PublishProgressPanel status="Publishing" stage="Đang phân tích Markdown" onClose={vi.fn()} />);
    expect(screen.getByText('Đang xuất bản ảnh chụp đã xác nhận. Bạn có thể tiếp tục chỉnh sửa tài liệu.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đóng' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hủy/ })).not.toBeInTheDocument();
  });

  it('keeps uncertainty Publishing and exposes conflict, prior-active failure, and local-change copy', () => {
    const { rerender } = render(<PublishProgressPanel status="Publishing" uncertain onClose={vi.fn()} />);
    expect(screen.getByText('Mất kết nối — chưa xác định kết quả.')).toBeInTheDocument();
    expect(screen.getByText('Đang xuất bản')).toBeInTheDocument();
    rerender(<PublishProgressPanel status="Publishing" conflict onOpenStatus={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Bộ tài liệu này đang được xuất bản. Mở trạng thái hiện tại để theo dõi.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở trạng thái' })).toBeInTheDocument();
    rerender(<PublishProgressPanel status="Failed" error="Khối mã quá 50.000 ký tự tại dòng 7, cột 1. Chia nhỏ bảng hoặc khối mã trong tài liệu nguồn rồi thử lại." onClose={vi.fn()} />);
    expect(screen.getByText(/Ảnh chụp trước vẫn đang hoạt động/)).toBeInTheDocument();
    rerender(<PublishProgressPanel status="Local changes" onClose={vi.fn()} />);
    expect(screen.getByText('Lần xuất bản vừa hoàn tất dùng ảnh chụp trước chỉnh sửa mới nhất.')).toBeInTheDocument();
  });

  it('polls accepted attempt through terminal In sync without spin', async () => {
    const session = {
      confirmRemoval: vi.fn(),
      cancelRemoval: vi.fn(),
      scan: vi.fn(async () => []),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-1' })),
      submitConfirmedAttempt: vi.fn(async () => ({ attemptId: 'attempt-1', status: 'Publishing' as const })),
      pollAcceptedAttempt: vi.fn(async () => ({
        attemptId: 'attempt-1',
        setId: 'set-a',
        status: 'In sync' as const,
        uncertain: false,
      })),
      closePreview: vi.fn(),
    };
    const onAnnounce = vi.fn();
    render(
      <PublishPreviewModal
        open
        preview={{ ...previewWithRemoval(), hasRemovals: false }}
        session={session as never}
        onClose={vi.fn()}
        onAnnounce={onAnnounce}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));

    expect(await screen.findByText('Đã xuất bản bộ tài liệu.')).toBeInTheDocument();
    expect(screen.getByText('Bộ tài liệu đã được đồng bộ với Knowledge Server.')).toBeInTheDocument();
    expect(session.pollAcceptedAttempt).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Đang xuất bản')).not.toBeInTheDocument();
  });

  it('renders terminal failure with prior-snapshot assurance and bounded error', async () => {
    const session = {
      confirmRemoval: vi.fn(),
      cancelRemoval: vi.fn(),
      scan: vi.fn(async () => []),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-1' })),
      submitConfirmedAttempt: vi.fn(async () => ({ attemptId: 'attempt-fail', status: 'Publishing' as const })),
      pollAcceptedAttempt: vi.fn(async () => ({
        attemptId: 'attempt-fail',
        setId: 'set-a',
        status: 'Failed' as const,
        error: { code: 'ATOMIC_BLOCK_TOO_LARGE', message: 'Khối mã quá 50.000 ký tự tại dòng 7, cột 1.' },
        uncertain: false,
      })),
      closePreview: vi.fn(),
    };
    render(
      <PublishPreviewModal
        open
        preview={{ ...previewWithRemoval(), hasRemovals: false }}
        session={session as never}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));

    expect(await screen.findByText('Xuất bản thất bại. Ảnh chụp trước vẫn đang hoạt động.')).toBeInTheDocument();
    expect(screen.getByText('Khối mã quá 50.000 ký tự tại dòng 7, cột 1.')).toBeInTheDocument();
  });

  it('retains Publishing status with warning on network uncertainty', async () => {
    const session = {
      confirmRemoval: vi.fn(),
      cancelRemoval: vi.fn(),
      scan: vi.fn(async () => []),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-1' })),
      submitConfirmedAttempt: vi.fn(async () => ({ attemptId: 'attempt-unc', status: 'Publishing' as const })),
      pollAcceptedAttempt: vi.fn(async () => ({
        attemptId: 'attempt-unc',
        setId: 'set-a',
        status: 'Publishing' as const,
        uncertain: true,
      })),
      closePreview: vi.fn(),
    };
    render(
      <PublishPreviewModal
        open
        preview={{ ...previewWithRemoval(), hasRemovals: false }}
        session={session as never}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));

    expect(await screen.findByText('Mất kết nối — chưa xác định kết quả.')).toBeInTheDocument();
    expect(screen.getByText('Đang xuất bản')).toBeInTheDocument();
  });

  it('renders bounded error on immediate publish rejection', async () => {
    const session = {
      confirmRemoval: vi.fn(),
      cancelRemoval: vi.fn(),
      scan: vi.fn(async () => []),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-1' })),
      submitConfirmedAttempt: vi.fn().mockRejectedValueOnce(new Error('raw network connection drop')),
      closePreview: vi.fn(),
    };
    render(
      <PublishPreviewModal
        open
        preview={{ ...previewWithRemoval(), hasRemovals: false }}
        session={session as never}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));

    expect((await screen.findAllByText('Không thể gửi ảnh chụp xuất bản. Kiểm tra kết nối và thử lại.')).length).toBeGreaterThan(0);
    expect(screen.queryByText('raw network connection drop')).not.toBeInTheDocument();
  });

  it('closing during publishing calls closePreview to abort observer only, sending zero cancel requests', async () => {
    let resolvePoll: (value: unknown) => void = () => {};
    const pollPromise = new Promise((resolve) => { resolvePoll = resolve; });
    const session = {
      confirmRemoval: vi.fn(),
      cancelRemoval: vi.fn(),
      scan: vi.fn(async () => []),
      confirmFindings: vi.fn(async () => ({ nonce: 'nonce-1' })),
      submitConfirmedAttempt: vi.fn(async () => ({ attemptId: 'attempt-running', status: 'Publishing' as const })),
      pollAcceptedAttempt: vi.fn(() => pollPromise),
      closePreview: vi.fn(),
    };
    const onClose = vi.fn();
    render(
      <PublishPreviewModal
        open
        preview={{ ...previewWithRemoval(), hasRemovals: false }}
        session={session as never}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));

    expect(await screen.findByText('Đang xuất bản')).toBeInTheDocument();
    const closeButton = screen.getByRole('button', { name: 'Đóng' });
    fireEvent.click(closeButton);

    expect(session.closePreview).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    resolvePoll({ status: 'Publishing', uncertain: true });
  });
});
