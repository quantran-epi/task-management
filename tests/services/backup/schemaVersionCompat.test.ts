// @vitest-environment node
/**
 * Version compatibility of the backup envelope around the v16 bump (Task D).
 *
 * The `'game'` enum member only WIDENED `scopeType`, so a v15 file must keep importing and a v17
 * file must be refused as "newer" rather than parsed leniently. The refusal carries a machine code
 * so the import modal can say "update the app" instead of "corrupt file".
 */
import { describe, expect, it } from 'vitest';
import {
  BACKUP_SCHEMA_VERSION,
  BackupEnvelopeSchema,
  LEGACY_BACKUP_MESSAGE,
  assertNoLegacyTables,
} from '../../../src/validation/backupSchemas';
import { validateBackupPayload } from '../../../src/services/backup/validateBackup';
import { APP_MARKER, CURRENT_SCHEMA_VERSION } from '../../../src/services/backup/exportBackup';

function basePayload(schemaVersion: number) {
  return {
    app: APP_MARKER,
    schemaVersion,
    exportedAt: '2026-12-01T10:00:00.000Z',
    tables: {},
    counts: {},
  };
}

describe('backup envelope version compat', () => {
  it('keeps the Zod envelope pinned to the current schema version', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(16);
    expect(CURRENT_SCHEMA_VERSION).toBe(16);
    expect(BackupEnvelopeSchema.safeParse(basePayload(16)).success).toBe(true);
    expect(BackupEnvelopeSchema.safeParse(basePayload(15)).success).toBe(false);
    expect(BackupEnvelopeSchema.safeParse(basePayload(17)).success).toBe(false);
  });

  it('refuses a newer file with SCHEMA_TOO_NEW, not a row-level error', () => {
    const result = validateBackupPayload(basePayload(17));
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ table: 'envelope', field: 'schemaVersion', code: 'SCHEMA_TOO_NEW' });
  });

  it('refuses a pre-v13 file with SCHEMA_TOO_OLD and the legacy message', () => {
    const result = validateBackupPayload(basePayload(12));
    expect(result.errors[0]).toMatchObject({ field: 'schemaVersion', code: 'SCHEMA_TOO_OLD' });
    expect(result.errors[0]?.message).toContain(LEGACY_BACKUP_MESSAGE);
  });

  it('still rejects a pre-31.2 payload carrying projects/milestones', () => {
    expect(() =>
      assertNoLegacyTables({ app: APP_MARKER, schemaVersion: 16, tables: { projects: [] } })
    ).toThrow(LEGACY_BACKUP_MESSAGE);
  });
});
