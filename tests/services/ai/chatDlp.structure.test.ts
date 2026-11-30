/**
 * The one-write-gate structure test (DESIGN Rev 9c §5.1).
 *
 * `chatRepo.saveMessage` / `updateChatMessageGrounding` are the ONLY places allowed to create or
 * mutate a chat row with free text, because they are the only ones that run DLP. This test reads
 * the source and fails when a new write site appears, so the gate cannot be bypassed by adding a
 * `db.chatMessages.add(...)` somewhere convenient.
 *
 * Reads source text instead of importing modules: the point is to catch a write in code that a
 * test never happens to import.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = 'src';

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

/** Strip block and line comments so a doc-comment mention is not counted as a write. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[^\n]*?\/\/[^\n]*$/gm, (line) => line.replace(/\/\/[^\n]*$/, ''));
}

/**
 * A write is `chatMessages` … `<mutator>(` possibly across lines (`db.chatMessages\n  .where(...)
 * .equals(id).delete()`). Scan a bounded window after each mention, stopping at the statement end
 * so a mutator belonging to the NEXT statement is never attributed to this one.
 *
 * `modify` is included because `toCollection().modify({content})` rewrites rows in place without
 * naming a mutator Dexie users think of as a "write" — it is the easiest way to bypass the gate.
 */
const MUTATOR =
  /\.\s*(add|put|bulkAdd|bulkPut|update|modify|delete|bulkDelete|clear)\s*\(/;
const WINDOW = 160;

interface Site {
  file: string;
  mutator: string;
}

function collectSites(): Site[] {
  const sites: Site[] = [];
  for (const file of walk(SRC)) {
    if (file.includes('__tests__')) continue;
    const source = stripComments(readFileSync(file, 'utf8'));
    // Plain `x.chatMessages…<mutator>(` (the restore path's `targetDb.chatMessages.clear()` too).
    // `chatMessages` must be a PROPERTY ACCESS here (`.chatMessages`); a bare name in a table
    // array (`[db.chatMessages, db.chatThreads]`) is not a write and would steal the next
    // statement's mutator.
    for (const match of source.matchAll(/chatMessages\s*\./g)) {
      const from = match.index + match[0].length - 1;
      const window = source.slice(from, from + WINDOW);
      const head = window.split(';')[0] ?? '';
      const hit = head.match(MUTATOR);
      if (hit) sites.push({ file, mutator: hit[1]! });
    }
    // Dexie's `tx.table('chatMessages')…<mutator>(` form bypasses the `.chatMessages` property.
    for (const match of source.matchAll(/table\(\s*['"]chatMessages['"]\s*\)/g)) {
      const from = match.index + match[0].length;
      const window = source.slice(from, from + WINDOW);
      const head = window.split(';')[0] ?? '';
      const hit = head.match(MUTATOR);
      if (hit) sites.push({ file, mutator: hit[1]! });
    }
  }
  return sites;
}

/**
 * Every write site by file, in the reviewed set. Adding one MUST come with either the DLP gate or
 * a `// ponytail:` note explaining why the write is not free text (superscript metadata, delete,
 * or restore). 261201-t2a set the baseline; Task 3 ("team về một cửa ghi") will shrink the
 * teamTranscriptRepo/teamRunCoordinator rows into `saveMessage`.
 */
const EXPECTED: Record<string, string[]> = {
  'src/db/repositories/chatRepo.ts': ['add', 'update', 'delete', 'delete', 'delete', 'clear'],
  'src/db/repositories/teamTranscriptRepo.ts': ['add', 'add', 'add', 'add', 'put'],
  'src/db/repositories/aiTeamRepo.ts': ['delete'],
  'src/db/repositories/cascadeRepo.ts': ['delete', 'delete'],
  'src/db/repositories/chatTabRepo.ts': ['delete'],
  'src/db/repositories/noteRepo.ts': ['delete'],
  'src/components/ai/aiOfficeGameFlow.ts': ['delete', 'delete'],
  'src/db/index.ts': ['delete', 'delete', 'delete'],
  'src/services/ai/office/teamRunCoordinator.ts': ['update', 'delete', 'update'],
  'src/services/backup/restoreBackup.ts': ['clear'],
};

describe('chatMessages write-gate structure', () => {
  const sites = collectSites();
  const actual = sites.reduce<Record<string, string[]>>((acc, site) => {
    (acc[site.file] ??= []).push(site.mutator);
    return acc;
  }, {});
  for (const file of Object.keys(actual)) actual[file]!.sort();

  it('has exactly the reviewed set of write sites', () => {
    const normalized = Object.fromEntries(
      Object.entries(EXPECTED).map(([file, mutators]) => [file, [...mutators].sort()])
    );
    expect(actual).toEqual(normalized);
  });

  it('keeps free-text creation inside the two gated chatRepo functions', () => {
    const creators = sites.filter((site) => site.mutator === 'add' || site.mutator === 'put');
    const gated = creators.filter((site) => site.file === 'src/db/repositories/chatRepo.ts');
    expect(gated.length).toBeGreaterThan(0);
    // Any creator outside chatRepo is the team transcript path, still awaiting Task 3's
    // consolidation and annotated as such.
    const ungated = creators.filter((site) => site.file !== 'src/db/repositories/chatRepo.ts');
    for (const site of ungated) {
      const source = readFileSync(site.file, 'utf8');
      expect(source).toContain('ponytail: Task 3 — team về một cửa ghi');
    }
  });

  it('never mutates a chat row directly from a component', () => {
    const fromComponents = sites.filter((site) => site.file.startsWith('src/components/'));
    // The only component-layer touch is the game clear, which deletes a whole thread.
    for (const site of fromComponents) {
      expect(site.mutator).toBe('delete');
    }
  });
});
