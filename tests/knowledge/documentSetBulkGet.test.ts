// @vitest-environment node
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import Dexie from 'dexie';
import { TaskPlannerDatabase } from '../../src/db/index';
import { getDocumentPublishStatuses } from '../../src/db/repositories/documentSetRepo';
import { generateId } from '../../src/utils/uuid';

describe('getDocumentPublishStatuses read amplification', () => {
  let dbName: string;
  let db: TaskPlannerDatabase;

  beforeEach(async () => {
    dbName = 'TestDocSetBulkGet_' + Math.random().toString(36).slice(2);
    db = new TaskPlannerDatabase(dbName);
    await db.open();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    db.close();
    await Dexie.delete(dbName);
  });

  it('fetches note bodies with one bulkGet instead of one get per document', async () => {
    const ids = Array.from({ length: 12 }, () => generateId());
    await db.notes.bulkAdd(
      ids.map((id) => ({
        id,
        type: 'document' as const,
        title: 'Probe',
        body: '# Probe',
        isPinned: false,
        createdAt: '2026-11-29T00:00:00.000Z',
        updatedAt: '2026-11-29T00:00:00.000Z',
      }))
    );

    const getSpy = vi.spyOn(db.notes, 'get');
    const bulkGetSpy = vi.spyOn(db.notes, 'bulkGet');
    const statuses = await getDocumentPublishStatuses(ids, db);

    expect(Object.keys(statuses)).toHaveLength(ids.length);
    expect(bulkGetSpy).toHaveBeenCalledTimes(1);
    // RED before owner fix: N individual notes.get calls.
    expect(getSpy).not.toHaveBeenCalled();
  });
});
