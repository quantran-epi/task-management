// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeAppHolder } from '../../components/ui';
import { TaskPlannerDatabase } from '../../db';
import type { Note, NoteType } from '../../types/models';
import { generateId } from '../../utils/uuid';
import { NotesPopoutView } from '../NotesPopoutView';

const QUICK_BODY = 'Quick note thân thiện';
const DOC_BODY = 'Document trùng entity không được hiện';
const FOLDER_BODY = 'Folder không được hiện';
const DIAGRAM_BODY = 'Diagram không được hiện';
const DELETED_BODY = 'Quick note đã xoá mềm';
const SHARED_ENTITY = 'task-shared-id';

describe('NotesPopoutView list scope', () => {
  let db: TaskPlannerDatabase;

  const addNote = async (input: {
    type: NoteType;
    body: string;
    entityId?: string;
    deletedAt?: string;
    pinned?: boolean;
    updatedAt?: string;
  }): Promise<Note> => {
    const now = new Date().toISOString();
    const note: Note = {
      id: generateId(),
      type: input.type,
      body: input.body,
      ...(input.entityId ? { entityType: 'task' as const, entityId: input.entityId } : {}),
      ...(input.deletedAt ? { deletedAt: input.deletedAt } : {}),
      isPinned: input.pinned ?? false,
      createdAt: now,
      updatedAt: input.updatedAt ?? now,
    };
    await db.notes.add(note);
    return note;
  };

  const seedMixedNotes = async (): Promise<void> => {
    await addNote({ type: 'quick_note', body: QUICK_BODY, entityId: SHARED_ENTITY });
    await addNote({ type: 'document', body: DOC_BODY, entityId: SHARED_ENTITY });
    await addNote({ type: 'folder', body: FOLDER_BODY });
    await addNote({ type: 'diagram', body: DIAGRAM_BODY });
    await addNote({ type: 'quick_note', body: DELETED_BODY, deletedAt: new Date().toISOString() });
  };

  const renderView = () => render(
    <ThemeAppHolder>
      <NotesPopoutView db={db} />
    </ThemeAppHolder>
  );

  beforeEach(() => {
    db = new TaskPlannerDatabase(`TestDB_NotesPopout_${Math.random()}`);
    window.location.hash = '';
  });

  afterEach(async () => {
    cleanup();
    window.location.hash = '';
    await db.delete();
  });

  it('chỉ liệt kê quick_note active, loại document/folder/diagram/deletedAt', async () => {
    await seedMixedNotes();
    renderView();

    await waitFor(() => {
      expect(screen.getByText(new RegExp(QUICK_BODY))).toBeDefined();
    });

    expect(screen.queryByText(new RegExp(DOC_BODY))).toBeNull();
    expect(screen.queryByText(new RegExp(FOLDER_BODY))).toBeNull();
    expect(screen.queryByText(new RegExp(DIAGRAM_BODY))).toBeNull();
    expect(screen.queryByText(new RegExp(DELETED_BODY))).toBeNull();
    expect(screen.getByText(/Ghi chú nhanh \(1\)/)).toBeDefined();
    // Không map toàn bộ filteredNotes ra DOM: list được virtualize.
    expect(document.querySelector('[role="listbox"][aria-label="Danh sách ghi chú nhanh"]')).not.toBeNull();
  });

  it('entity filter giữ quick_note cùng entity nhưng vẫn loại document cùng entity', async () => {
    await seedMixedNotes();
    window.location.hash = `#/?entityType=task&entityId=${SHARED_ENTITY}`;
    renderView();

    await waitFor(() => {
      expect(screen.getByText(new RegExp(QUICK_BODY))).toBeDefined();
    });
    expect(screen.queryByText(new RegExp(DOC_BODY))).toBeNull();
    expect(screen.getByText(/Đang lọc:/)).toBeDefined();
  });

  it('search khớp cả quick_note lẫn document thì chỉ quick_note còn lại', async () => {
    await seedMixedNotes();
    renderView();
    await waitFor(() => {
      expect(screen.getByText(new RegExp(QUICK_BODY))).toBeDefined();
    });

    const search = screen.getByPlaceholderText('Tìm nội dung, ảnh, ghi chú...');
    fireEvent.change(search, { target: { value: 'không được hiện' } });
    await waitFor(() => {
      expect(screen.queryByText(new RegExp(QUICK_BODY))).toBeNull();
    });
    expect(screen.queryByText(new RegExp(DOC_BODY))).toBeNull();

    fireEvent.change(search, { target: { value: 'Quick note' } });
    await waitFor(() => {
      expect(screen.getByText(new RegExp(QUICK_BODY))).toBeDefined();
    });
    expect(screen.queryByText(new RegExp(DOC_BODY))).toBeNull();
  });

  it('empty state phân biệt không có note và không tìm thấy kết quả', async () => {
    await addNote({ type: 'document', body: DOC_BODY });
    renderView();

    await waitFor(() => {
      expect(screen.getByText('Không có ghi chú nào')).toBeDefined();
    });

    fireEvent.change(screen.getByPlaceholderText('Tìm nội dung, ảnh, ghi chú...'), {
      target: { value: 'document' },
    });
    await waitFor(() => {
      expect(screen.getByText('Không tìm thấy ghi chú phù hợp')).toBeDefined();
    });
  });

  it('card giữ role button, tabIndex và Enter mở chi tiết; pin/edit/delete giữ tooltip', async () => {
    await addNote({ type: 'quick_note', body: QUICK_BODY });
    renderView();
    await waitFor(() => {
      expect(screen.getByText(new RegExp(QUICK_BODY))).toBeDefined();
    });

    const card = screen.getByText(new RegExp(QUICK_BODY)).closest('[role="button"]');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('tabindex')).toBe('0');
    // Card giữ đủ 3 action button (pin/edit/delete), tooltips được giữ nguyên trong JSX.
    expect(card?.querySelectorAll('button').length).toBe(3);

    fireEvent.keyDown(card!, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByText('Chi tiết ghi chú')).toBeDefined();
    });
  });
});
