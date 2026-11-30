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

/**
 * Tables whose rows carry user-visible text and therefore have to pass a DLP gate on write.
 * `chatMessages` = transcript; `teamMessages` = the routing log (`TeamMessage.content`, no max).
 */
const TEXT_TABLES = ['chatMessages', 'teamMessages'] as const;

function collectSites(): Site[] {
  const sites: Site[] = [];
  for (const file of walk(SRC)) {
    if (file.includes('__tests__')) continue;
    const source = stripComments(readFileSync(file, 'utf8'));
    for (const table of TEXT_TABLES) {
      // Plain `x.<table>…<mutator>(` (the restore path's `targetDb.<table>.clear()` too).
      // The table name must be a PROPERTY ACCESS here; a bare name in a table array
      // (`[db.chatMessages, db.chatThreads]`) is not a write and would steal the next
      // statement's mutator.
      for (const match of source.matchAll(new RegExp(`${table}\\s*\\.`, 'g'))) {
        const from = match.index + match[0].length - 1;
        const window = source.slice(from, from + WINDOW);
        const head = window.split(';')[0] ?? '';
        const hit = head.match(MUTATOR);
        if (hit) sites.push({ file, mutator: `${table}.${hit[1]!}` });
      }
      // Dexie's `tx.table('<table>')…<mutator>(` form bypasses the property access.
      for (const match of source.matchAll(
        new RegExp(`table\\(\\s*['"]${table}['"]\\s*\\)`, 'g')
      )) {
        const from = match.index + match[0].length;
        const window = source.slice(from, from + WINDOW);
        const head = window.split(';')[0] ?? '';
        const hit = head.match(MUTATOR);
        if (hit) sites.push({ file, mutator: `${table}.${hit[1]!}` });
      }
    }
  }
  return sites;
}

/**
 * Every write site by file, in the reviewed set. Adding one MUST come with either the DLP gate or
 * a note explaining why the write carries no free text (metadata patch, delete, restore).
 * 261201-t2a set the chatMessages baseline; Task 3.1 gated the team writes and added teamMessages.
 */
const EXPECTED: Record<string, string[]> = {
  'src/db/repositories/chatRepo.ts': [
    'chatMessages.add', 'chatMessages.update',
    'chatMessages.delete', 'chatMessages.delete', 'chatMessages.delete', 'chatMessages.clear',
  ],
  'src/db/repositories/teamTranscriptRepo.ts': [
    'chatMessages.add', 'chatMessages.add', 'chatMessages.add', 'chatMessages.add',
    'chatMessages.put',
  ],
  'src/services/ai/office/teamEventLog.ts': ['teamMessages.add'],
  'src/db/repositories/aiTeamRepo.ts': ['chatMessages.delete', 'teamMessages.delete'],
  'src/db/repositories/cascadeRepo.ts': ['chatMessages.delete', 'chatMessages.delete'],
  'src/db/repositories/chatTabRepo.ts': ['chatMessages.delete'],
  'src/db/repositories/noteRepo.ts': ['chatMessages.delete'],
  'src/components/ai/aiOfficeGameFlow.ts': [
    'chatMessages.delete', 'chatMessages.delete', 'teamMessages.delete',
  ],
  'src/db/index.ts': ['chatMessages.delete', 'chatMessages.delete', 'chatMessages.delete'],
  'src/services/ai/office/teamRunCoordinator.ts': [
    'chatMessages.update', 'chatMessages.delete', 'chatMessages.update', 'teamMessages.delete',
  ],
  'src/services/backup/restoreBackup.ts': ['chatMessages.clear', 'teamMessages.clear'],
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

  it('keeps every free-text creation behind a maskChatText call', () => {
    const creators = sites.filter(
      (site) => site.mutator.endsWith('.add') || site.mutator.endsWith('.put')
    );
    expect(creators.length).toBeGreaterThan(0);
    // Every creating file must import the gate. Task 3.1 closed the last hold-outs
    // (`teamTranscriptRepo`, `teamEventLog`), so the old ponytail allowlist is gone.
    for (const file of new Set(creators.map((site) => site.file))) {
      const source = readFileSync(file, 'utf8');
      // The gate is either the raw masker or the row sanitizer built on it.
      expect(source.includes('maskChatText') || source.includes('sanitizeChatRow')).toBe(true);
    }
  });

  it('never mutates a text row directly from a component', () => {
    const fromComponents = sites.filter((site) => site.file.startsWith('src/components/'));
    // The only component-layer touch is the game clear, which deletes whole threads.
    for (const site of fromComponents) {
      expect(site.mutator.endsWith('.delete')).toBe(true);
    }
  });
});
