import { describe, expect, it } from 'vitest';
import { byCreatedAt } from '../../src/utils/sortByCreatedAt';

describe('byCreatedAt', () => {
  it('orders by createdAt', () => {
    const rows = [
      { id: 'b', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'a', createdAt: '2026-01-01T00:00:00.000Z' },
    ];
    expect(byCreatedAt(rows).map((r) => r.id)).toEqual(['a', 'b']);
  });

  // The reason the tie-break exists: equal timestamps must not fall back to input order,
  // which for IndexedDB rows is whatever the storage cursor produced.
  it('breaks a same-millisecond tie by id, regardless of input order', () => {
    const at = '2026-01-01T00:00:00.000Z';
    const descending = [
      { id: 'c', createdAt: at },
      { id: 'a', createdAt: at },
      { id: 'b', createdAt: at },
    ];
    expect(byCreatedAt([...descending]).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(byCreatedAt([...descending].reverse()).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});
