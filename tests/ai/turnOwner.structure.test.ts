/**
 * Structure pin for Task 4 (design Rev 3 §5.2/§5.3): proves no second owner for a team turn.
 *
 * Reads source text instead of importing modules — the invariant is about files that a test
 * never happens to import. Same idiom as `tests/services/ai/chatDlp.structure.test.ts`.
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

/** Strip block and line comments so a doc-comment mention is not counted as code. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[^\n]*?\/\/[^\n]*$/gm, (line) => line.replace(/\/\/[^\n]*$/, ''));
}

const REGISTRY_IMPORT = /from\s+['"][^'"]*conversationRuntimeRegistry['"]/;

/**
 * The exact set of modules allowed to import the conversation registry. A new entry is a new
 * front door for chat turns and has to be reviewed, not silently added.
 */
const ALLOWED = [
  'src/components/ai/AIChatDrawer.tsx',
  'src/components/ai/AIOfficeGame.tsx',
  'src/components/ai/ActiveAiTurnIndicator.tsx',
  'src/components/ai/aiOfficeGameChat.ts',
  // Phase 3 §5.2: the game modal's view alias needs a release point; it holds the registry type
  // only (no runtime is created or submitted here), so it is a lease, not a front door.
  'src/components/ai/runtime/gameModalViewAlias.ts',
  'src/components/ai/runtime/requestRegistry.ts',
  'src/components/ai/runtime/tabRuntimes.ts',
  'src/components/ai/runtime/turnAdapter.ts',
  'src/components/ai/runtime/useChatTurn.ts',
  'src/hooks/useTeamRunTeardown.ts',
];

function filesImportingRegistry(): string[] {
  const found: string[] = [];
  for (const file of walk(SRC)) {
    // `src/components/ai/__tests__/aiOfficeGameChat.test.ts` also mentions the module.
    if (file.includes('__tests__')) continue;
    if (REGISTRY_IMPORT.test(stripComments(readFileSync(file, 'utf8')))) found.push(file);
  }
  return found;
}

const read = (file: string): string => readFileSync(file, 'utf8');

describe('turn ownership structure', () => {
  it('keeps the registry import set exactly as reviewed', () => {
    expect(filesImportingRegistry().sort()).toEqual([...ALLOWED].sort());
  });

  it('names any module that imports the registry without being on the list', () => {
    // `toEqual` alone prints a diff that is hard to act on; this message says which file to look at.
    const extra = filesImportingRegistry()
      .filter((file) => !ALLOWED.includes(file))
      .sort();
    expect(extra, 'file import registry nhưng không có trong ALLOWED: ' + extra.join(', ')).toEqual([]);
  });

  it('never lets the team layer import the conversation registry', () => {
    expect(filesImportingRegistry().filter((file) => file.startsWith('src/services/ai/office/'))).toEqual(
      []
    );
  });

  it('has no literal team conversation key in the shell', () => {
    // Coarse net: it catches a directly-written `team:` key, not string interpolation. The real
    // invariant is the two cases above; this one is an early warning, not a proof.
    const hits: string[] = [];
    for (const file of walk(SRC)) {
      if (file.includes('__tests__')) continue;
      const source = stripComments(readFileSync(file, 'utf8'));
      for (const match of source.matchAll(/conversationKey(?:Of|ForTab)\(/g)) {
        const window = source.slice(match.index, match.index + 240);
        if (/['"`]team:/.test(window)) hits.push(`${file}: ${window.split('\n')[0]?.trim()}`);
      }
    }
    expect(hits, 'khoá hội thoại literal mang tiền tố team: ' + hits.join(' | ')).toEqual([]);
  });

  it('keeps the scheduler the only team-turn owner', () => {
    const coordinator = read('src/services/ai/office/teamRunCoordinator.ts');
    expect(coordinator).toContain('createTeamRunScheduler(');
    expect(coordinator).not.toContain('conversationRuntimeRegistry');
  });

  // Phase 3 T3 (e2): the two shells must not borrow each other's owner. Comments mention the
  // other side constantly (the game's send path is *described* as `coordinator.send`), so the
  // search runs on stripped source. The rule is per line: a coordinator handle may not be
  // called with `.send(` (the game writes through `sendCeoCommand`, the flow layer), and the
  // workspace may not call `registry.submit(`.
  it('e2: neither shell calls the other shell’s submit path', () => {
    const linesWith = (file: string, receiver: RegExp, call: RegExp): string[] =>
      stripComments(read(file))
        .split('\n')
        .filter((line) => receiver.test(line) && call.test(line));
    const gameHits = linesWith('src/components/ai/AIOfficeGame.tsx', /coordinator/i, /\.\s*send\s*\(/);
    const workspaceHits = linesWith('src/components/ai/office/TeamWorkspace.tsx', /registry/i, /\.\s*submit\s*\(/);
    expect(gameHits, 'game gọi thẳng coordinator.send: ' + gameHits.join(' | ')).toEqual([]);
    expect(workspaceHits, 'workspace gọi thẳng registry.submit: ' + workspaceHits.join(' | ')).toEqual([]);
    expect(stripComments(read('src/components/ai/AIOfficeGame.tsx'))).not.toContain('TeamRunCoordinator');
    expect(stripComments(read('src/components/ai/office/TeamWorkspace.tsx'))).not.toContain(
      'conversationRuntimeRegistry'
    );
  });

  // Phase 3 T3 (e3): routing is decided by the OWNER of the scope (`turnOwner.ts`), never by
  // data. A repository that reads `scopeType` to pick a writer is a second router.
  it('e3: no transcript writer routes on scopeType', () => {
    for (const file of [
      'src/db/repositories/chatRepo.ts',
      'src/db/repositories/teamTranscriptRepo.ts',
    ]) {
      const source = stripComments(read(file));
      expect(source, `${file} đọc owner map để định tuyến`).not.toMatch(
        /turnOwner|assertConversationScope|TURN_OWNER_MISMATCH|conversationRuntimeRegistry/
      );
    }
  });
});

describe('stop / teardown touch both owner sets', () => {
  it('“Dừng tất cả” calls both registries', () => {
    const source = read('src/components/ai/ActiveAiTurnIndicator.tsx');
    expect(source).toContain('abortAllChatTurns(');
    expect(source).toContain('aiTurnManager.abortAll()');
  });

  it('app exit aborts chat turns before disposing team runs', () => {
    // Comments in this file mention both calls, so the indices only mean anything once stripped.
    const source = stripComments(read('src/hooks/useTeamRunTeardown.ts'));
    const chatIndex = source.indexOf('abortAllChatTurns(');
    const teamIndex = source.indexOf('disposeAllRuns(');
    expect(chatIndex).toBeGreaterThanOrEqual(0);
    expect(teamIndex).toBeGreaterThanOrEqual(0);
    expect(chatIndex).toBeLessThan(teamIndex);
  });
});
