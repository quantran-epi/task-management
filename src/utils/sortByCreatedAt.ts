/**
 * Oldest-first display order.
 *
 * The `id` tie-break is load-bearing: two rows created in the same millisecond (a batch
 * import, a fixture) would otherwise come back in whatever order the storage cursor happened
 * to use, so a list's order changed between runs. It is also what makes this sort's output
 * reproducible in a test.
 */
export function byCreatedAt<T extends { id: string; createdAt: string }>(rows: T[]): T[] {
  return rows.sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0
      : a.createdAt < b.createdAt
        ? -1
        : 1,
  );
}
