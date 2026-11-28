// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TaskPlannerDatabase } from '../../src/db';
import { GitHubAuthProvider } from '../../src/context/GitHubAuthContext';
import { KnowledgeConfigProvider } from '../../src/services/knowledge/knowledgeConfig';
import { SettingsView } from '../../src/views/SettingsView';

// Stub only the two cards on the wiring seam: the real cards need live discovery and
// DB-backed MCP servers, while this suite pins the counter handshake between them.
vi.mock('../../src/components/settings/McpConfigCard', () => ({
  McpConfigCard: ({ onConfigChange }: { onConfigChange?: () => void }) => (
    <button type="button" onClick={() => onConfigChange?.()}>
      Đổi cấu hình MCP
    </button>
  ),
}));

vi.mock('../../src/components/settings/AiToolCatalogCard', () => ({
  AiToolCatalogCard: ({ reloadToken }: { reloadToken?: number }) => (
    <div data-testid="catalog-reload-token">{reloadToken ?? 0}</div>
  ),
}));

describe('SettingsView AI tab: MCP config change reloads the AI tool catalog', () => {
  let db: TaskPlannerDatabase;

  beforeAll(async () => {
    db = new TaskPlannerDatabase(`test-settings-catalog-sync-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await db.open();
  });

  afterAll(async () => {
    // Let any live-query teardown settle before closing; a premature close races with
    // the provider subscriptions and surfaces as an unhandled DatabaseClosedError.
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      await db.close();
      await db.delete();
    } catch {
      // ignore late live-query cleanup
    }
  });

  beforeEach(async () => {
    await db.settings.clear();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('increments the catalog reload token exactly once after an MCP config change', async () => {
    render(
      <KnowledgeConfigProvider db={db}>
        <GitHubAuthProvider>
          <SettingsView db={db} defaultActiveTab="ai" />
        </GitHubAuthProvider>
      </KnowledgeConfigProvider>
    );

    const token = screen.getByTestId('catalog-reload-token');
    expect(token).toHaveTextContent('0');

    fireEvent.click(screen.getByRole('button', { name: 'Đổi cấu hình MCP' }));

    await waitFor(() => {
      expect(screen.getByTestId('catalog-reload-token')).toHaveTextContent('1');
    });
  });
});
