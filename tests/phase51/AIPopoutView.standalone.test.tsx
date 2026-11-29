// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIChatProvider, useAIChat } from '../../src/context/AIChatContext';
import { AIPopoutView } from '../../src/views/AIPopoutView';
import { AI_DRAFT_EVENT, AI_SCOPE_EVENT } from '../../src/utils/aiPopout';
import { TaskPlannerDatabase } from '../../src/db';
import { createEmployee, createSkill } from '../../src/db/repositories/aiOfficeRepo';
import { buildPolicyPayload, DEVICE_POLICY_SETTINGS_KEY, parsePolicyPayload } from '../../src/services/telegram/telegramDevicePolicy';
import { clearGroundedTurnTestHooks, setGroundedTurnTestHooks } from '../../src/services/ai/groundedTurnDeps';
import { aiDebugService } from '../../src/services/ai/aiDebugService';
import * as nineRouterTokenService from '../../src/services/ai/nineRouterTokenService';
import * as orchestrator from '../../src/services/ai/aiOrchestratorLoop';
import type { TelegramWhitelistUser } from '../../src/services/telegram/telegramTypes';

const runGroundedTurn = vi.fn(async (input: { query: string }) => ({ kind: 'operational' as const, routedQuery: input.query }));

const { invokeMock, messages } = vi.hoisted(() => ({ invokeMock: vi.fn(), messages: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
vi.mock('../../src/components/ui/message', () => ({ useMessage: () => messages }));

const { tauriListen, webviewWindow, tauriWindow } = vi.hoisted(() => ({
  tauriListen: { listen: vi.fn(), emitTo: vi.fn().mockResolvedValue(undefined) },
  webviewWindow: {
    getCurrentWebviewWindow: vi.fn(),
  },
  tauriWindow: {
    isAiWindowAlwaysOnTop: vi.fn(),
    setAiWindowAlwaysOnTop: vi.fn(),
    closeCurrentAiPopoutWindow: vi.fn(),
    PhysicalPosition: vi.fn(),
    PhysicalSize: vi.fn(),
    currentMonitor: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('@tauri-apps/api/event', () => tauriListen);
vi.mock('@tauri-apps/api/webviewWindow', () => webviewWindow);
vi.mock('@tauri-apps/api/window', () => tauriWindow);
vi.mock('../../src/utils/aiPopout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/aiPopout')>();
  return { ...actual, ...tauriWindow };
});

const ScopeProbe = () => {
  const { activeScope } = useAIChat();
  return <div data-testid="scope-probe">{`${activeScope.type}:${activeScope.id ?? ''}`}</div>;
};

describe('standalone chat shell', () => {
  let messageSpy: ReturnType<typeof vi.spyOn>;
  let storageGetSpy: ReturnType<typeof vi.spyOn>;
  let loopSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    clearGroundedTurnTestHooks();
    vi.spyOn(aiDebugService, 'startTurn').mockImplementation(() => `turn_${Date.now()}`);
    setGroundedTurnTestHooks({ runGroundedTurn });
    vi.spyOn(nineRouterTokenService, 'getNineRouterApiKey').mockResolvedValue('test-key');
    vi.spyOn(nineRouterTokenService, 'getNineRouterConfig').mockResolvedValue({
      endpoint: 'http://localhost:20128', defaultModel: 'model-a', charLimit: 12000,
    });
    loopSpy = vi.spyOn(orchestrator, 'runAiOrchestratorLoop').mockImplementation(async () => ({
      fullResponse: 'phản hồi kiểm tra',
      cleanResponse: 'phản hồi kiểm tra',
      messages: [], tokenUsage: {}, generatedFiles: [], truncated: false, loopLimitReached: false,
    }));
    localStorage.clear();
    window.location.hash = '#ai-popout?scopeType=task&scopeId=malicious&scopeTitle=leak';
    (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ = {};
    tauriListen.listen.mockResolvedValue(() => {});
    tauriWindow.isAiWindowAlwaysOnTop.mockResolvedValue(false);
    localStorage.setItem('planner:ai_popout_geometry', JSON.stringify({ width: 900, height: 900, alwaysOnTop: true }));
    webviewWindow.getCurrentWebviewWindow.mockReturnValue({
      unmaximize: vi.fn().mockResolvedValue(undefined),
      setSize: vi.fn().mockResolvedValue(undefined),
      setPosition: vi.fn().mockResolvedValue(undefined),
      setAlwaysOnTop: vi.fn().mockResolvedValue(undefined),
      onMoved: vi.fn().mockResolvedValue(() => {}),
      onResized: vi.fn().mockResolvedValue(() => {}),
      outerPosition: vi.fn(),
      outerSize: vi.fn(),
      isAlwaysOnTop: vi.fn(),
    });
    messageSpy = vi.spyOn(window, 'addEventListener');
    storageGetSpy = vi.spyOn(Storage.prototype, 'getItem');
  });

  it('registers no parent listeners and performs no geometry work (T-51-05/06/07)', async () => {
    render(
      <AIChatProvider>
        <AIPopoutView standaloneChat />
      </AIChatProvider>
    );
    await new Promise((resolve) => setTimeout(resolve, 50));

    const listenedEvents = tauriListen.listen.mock.calls.map((call: unknown[]) => call[0]);
    expect(listenedEvents).not.toContain(AI_SCOPE_EVENT);
    expect(listenedEvents).not.toContain(AI_DRAFT_EVENT);
    expect(messageSpy.mock.calls.filter((call: unknown[]) => call[0] === 'message')).toHaveLength(0);
    expect(webviewWindow.getCurrentWebviewWindow).not.toHaveBeenCalled();
    expect(tauriWindow.isAiWindowAlwaysOnTop).not.toHaveBeenCalled();
    expect(tauriWindow.setAiWindowAlwaysOnTop).not.toHaveBeenCalled();
    expect(storageGetSpy.mock.calls.filter((call: unknown[]) => call[0] === 'planner:ai_popout_geometry')).toHaveLength(0);
    expect(window.dispatchEvent(new MessageEvent('message', {
      origin: window.location.origin,
      data: { type: AI_DRAFT_EVENT, text: 'parent draft' },
    }))).toBe(true);
  });

  it('hides popout affordances, forces global scope, and keeps tab bar and composer', () => {
    render(
      <AIChatProvider>
        <ScopeProbe />
        <AIPopoutView standaloneChat />
      </AIChatProvider>
    );

    expect(screen.getByTestId('scope-probe')).toHaveTextContent('global:');
    expect(screen.queryByLabelText('Đóng ngăn trò chuyện')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tùy chọn khác')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Đổi phạm vi ngữ cảnh')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mở cửa sổ riêng (Popout)')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toBeInTheDocument();
  });

  it('opens a full-width settings Modal without remounting chat or losing draft', async () => {
    render(
      <AIChatProvider>
        <AIPopoutView standaloneChat />
      </AIChatProvider>
    );

    const composer = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(composer, { target: { value: 'giữ nháp khi mở cài đặt' } });
    const gear = screen.getByTestId('chat-settings-gear');
    expect(gear).toHaveAccessibleName('Mở Cài đặt AI');

    fireEvent.click(gear);

    await waitFor(() => {
      expect(screen.getByText('AI Settings · tất cả')).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toHaveValue('giữ nháp khi mở cài đặt');
    expect(document.querySelector('.ant-modal-container')).not.toBeNull();
    expect(document.querySelector('.ant-drawer')).toBeNull();
    const modal = screen.getByText('AI Settings · tất cả').closest('.ant-modal') as HTMLElement | null;
    expect(modal).not.toBeNull();
    expect(modal?.style.width).toBe('calc(100vw - 48px)');
  });

  it('switches to the real AI office panel without unmounting chat or adding a gate', async () => {
    const dbName = `StandaloneOfficeTestDB_${Math.random().toString(36).slice(2)}`;
    const db = new TaskPlannerDatabase(dbName);
    await db.open();
    await createEmployee(
      { name: 'Lan Văn Phòng', role: 'Frontend Dev', capability: 'React UI', persona: 'Senior Frontend', model: 'model-a' },
      db
    );
    await createSkill({ name: 'Viết đặc tả', description: 'Quy trình đặc tả', body: '# Đặc tả' }, db);

    const view = render(
      <AIChatProvider>
        <AIPopoutView standaloneChat db={db} />
      </AIChatProvider>
    );

    const switcher = screen.getByTestId('chat-standalone-panel-switch');
    expect(switcher).toContainElement(screen.getByRole('radiogroup', { name: 'Chọn bảng điều khiển AI' }));
    const chatOption = screen.getByTestId('chat-standalone-panel-chat');
    const officeOption = screen.getByTestId('chat-standalone-panel-office');
    expect(officeOption).toHaveTextContent('Văn phòng AI');
    expect(chatOption.closest('label')?.querySelector('input')).toBeChecked();
    expect(switcher).toBeInTheDocument();

    const composer = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(composer, { target: { value: 'nháp sống qua chuyển panel' } });

    fireEvent.click(officeOption);
    expect(await screen.findByTestId('ai-office-view')).toBeInTheDocument();
    expect(screen.getByTestId('ai-office-segment-employees')).toBeInTheDocument();
    expect(await screen.findByText('Lan Văn Phòng')).toBeInTheDocument();
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).not.toBeVisible();

    fireEvent.click(chatOption);
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toBeVisible();
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toHaveValue('nháp sống qua chuyển panel');
    expect(screen.queryByTestId('ai-office-view')).not.toBeInTheDocument();

    const source = readFileSync(resolve(process.cwd(), 'src/views/AIPopoutView.tsx'), 'utf8');
    expect(source).not.toMatch(/standaloneChat\s*&&\s*\(/);
    expect(source).toContain("? 'unmanaged'");
    expect(source).toContain('devicePolicy={standaloneChat ? undefined : devicePolicy}');

    view.unmount();
    db.close();
    await TaskPlannerDatabase.delete(dbName);
  });

  it('routes every AI surface to the standalone chat DB singleton', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/views/AIPopoutView.tsx'), 'utf8');
    expect(source).toContain("import { chatWindowDb } from '../db/chatWindowDb'");
    expect(source).toMatch(/standaloneChat\s*\?\s*chatWindowDb\s*:\s*defaultDb/);
    expect(source).toContain('db={activeDb}');
  });

  it('lets an unwhitelisted standalone chat send a message with no policy or access state', async () => {
    const dbName = `StandalonePopoutTestDB_${Math.random().toString(36).slice(2)}`;
    const db = new TaskPlannerDatabase(dbName);
    await db.open();
    const source = readFileSync(resolve(process.cwd(), 'src/views/AIPopoutView.tsx'), 'utf8');
    expect(source).not.toMatch(/standaloneChat\s*&&\s*\(/);
    expect(source).toContain("? 'unmanaged'");

    const view = render(<AIChatProvider><AIPopoutView standaloneChat db={db} /></AIChatProvider>);
    const composer = await screen.findByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(composer, { target: { value: 'chưa whitelist vẫn chat được' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    await waitFor(() => {
      expect(loopSpy).toHaveBeenCalled();
    }, { timeout: 10000 });
    expect(messages.error).not.toHaveBeenCalledWith('Chưa có quyền dùng Chat. Liên hệ admin để được cấp quyền.');
    expect(messages.error).not.toHaveBeenCalledWith('Chính sách thiết bị hết hạn');
    expect(await screen.findByText('chưa whitelist vẫn chat được')).toBeInTheDocument();
    expect(screen.getByTestId('chat-settings-gear')).toBeInTheDocument();
    view.unmount();
    db.close();
    await TaskPlannerDatabase.delete(dbName);
  });

  it('keeps the docked popout policy gate and Telegram/remote policy surface intact', async () => {
    const dbName = `DockedPopoutTestDB_${Math.random().toString(36).slice(2)}`;
    const db = new TaskPlannerDatabase(dbName);
    await db.open();
    const now = new Date().toISOString();
    const row: TelegramWhitelistUser = {
      chatId: '123456789', telegramUserId: '123456789', name: 'Standalone', status: 'active',
      deviceStatus: 'approved', dataScope: 'full', dailyLimit: 10, usedToday: 0,
      lastActiveDate: '2026-11-27', maxHistoryTurns: 5, overQuotaCommandsUsed: 0, overQuotaAttempts: 0,
      allowedModels: ['model-a'], remoteSettings: {}, createdAt: now, updatedAt: now,
    };
    const policy = parsePolicyPayload(buildPolicyPayload(row, '2099-01-01T00:00:00.000Z'));
    await db.settings.put({ key: DEVICE_POLICY_SETTINGS_KEY, value: { ...policy, expiresAt: '2000-01-01T00:00:00.000Z' } });
    const source = readFileSync(resolve(process.cwd(), 'src/views/AIPopoutView.tsx'), 'utf8');
    const remoteSource = readFileSync(resolve(process.cwd(), 'src/services/telegram/standaloneAccessService.ts'), 'utf8');
    const monitorSource = readFileSync(resolve(process.cwd(), 'src/views/TelegramMonitorView.tsx'), 'utf8');
    expect(source).toContain('resolveEffectiveChatConfig');
    expect(source).toContain('devicePolicy={standaloneChat ? undefined : devicePolicy}');
    expect(remoteSource).toContain('ACCESS_STATE_SETTINGS_KEY');
    expect(remoteSource).toContain('pollStandaloneAccess');
    expect(remoteSource).toContain('saveAccessState');
    expect(monitorSource).toContain('standalone_access_list');

    const view = render(<AIChatProvider><AIPopoutView standaloneChat={false} db={db} /></AIChatProvider>);
    const composer = await screen.findByLabelText('Nội dung tin nhắn trò chuyện AI');
    await expect(db.settings.get(DEVICE_POLICY_SETTINGS_KEY)).resolves.toBeDefined();
    fireEvent.change(composer, { target: { value: 'bị chặn bởi policy hết hạn' } });
    await waitFor(() => {
      expect(composer).toHaveValue('bị chặn bởi policy hết hạn');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    await waitFor(() => {
      expect(messages.error).toHaveBeenCalledWith('Chưa có quyền dùng Chat. Liên hệ admin để được cấp quyền.');
    });
    expect(loopSpy).not.toHaveBeenCalled();
    view.unmount();
    db.close();
    await TaskPlannerDatabase.delete(dbName);
  });

  it('matches chat header chrome and keeps the switcher inside a narrow viewport (F-01/F-02)', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/views/AIPopoutView.tsx'), 'utf8');
    const barBlock = source.slice(
      source.indexOf('data-testid="chat-standalone-panel-switch"'),
      source.indexOf('<Segmented', source.indexOf('data-testid="chat-standalone-panel-switch"'))
    );
    expect(barBlock).toContain('height: 34');
    expect(barBlock).toContain('var(--bg-elev');
    expect(barBlock).toContain('var(--border');
    expect(barBlock).toContain("boxSizing: 'border-box'");
    expect(barBlock).not.toContain('token.colorBorderSecondary');
    expect(source).toContain('minWidth: 0');
    expect(source).toContain("width: 'min(100%, 320px)'");

    render(<AIChatProvider><AIPopoutView standaloneChat /></AIChatProvider>);
    expect(screen.getByRole('radiogroup', { name: 'Chọn bảng điều khiển AI' })).toBeInTheDocument();
    expect(screen.getByTestId('chat-standalone-panel-switch')).toBeInTheDocument();
  });

  it('exposes the panel switch as two real radios activatable without a mouse (F-04)', async () => {
    render(<AIChatProvider><AIPopoutView standaloneChat /></AIChatProvider>);

    const chatRadio = screen.getByRole('radio', { name: 'AI Chat' });
    const officeRadio = screen.getByRole('radio', { name: 'Văn phòng AI' });
    expect(chatRadio).toBeChecked();
    expect(officeRadio).not.toBeChecked();

    fireEvent.click(officeRadio);
    expect(await screen.findByTestId('ai-office-view')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Văn phòng AI' })).toBeChecked();
    expect(await screen.findByText('Chưa có nhân viên AI nào')).toBeInTheDocument();
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).not.toBeVisible();

    fireEvent.click(screen.getByRole('radio', { name: 'AI Chat' }));
    expect(screen.getByLabelText('Nội dung tin nhắn trò chuyện AI')).toBeVisible();
    expect(screen.queryByTestId('ai-office-view')).not.toBeInTheDocument();
  });

  it('keeps theme and settings reachable in office while preserving draft and unmanaged state (F-03/F-05/F-06)', async () => {
    const dbName = `StandaloneOfficeControlsDB_${Math.random().toString(36).slice(2)}`;
    const db = new TaskPlannerDatabase(dbName);
    await db.open();
    await createEmployee(
      { name: 'Nhân viên thật', role: 'Frontend Dev', capability: 'React UI', persona: 'Senior Frontend', model: 'model-a' },
      db
    );

    const view = render(<AIChatProvider><AIPopoutView standaloneChat db={db} /></AIChatProvider>);
    const composer = screen.getByLabelText('Nội dung tin nhắn trò chuyện AI');
    fireEvent.change(composer, { target: { value: 'nháp giữ qua office' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Văn phòng AI' }));
    expect(await screen.findByTestId('ai-office-view')).toBeInTheDocument();
    expect(await screen.findByText('Nhân viên thật')).toBeInTheDocument();

    const themeToggle = screen.getByTestId('chat-standalone-office-theme-toggle');
    const gear = screen.getByTestId('chat-standalone-office-settings');
    expect(themeToggle).toHaveAccessibleName('Chuyển đổi giao diện sáng/tối (Văn phòng AI)');
    expect(gear).toHaveAccessibleName('Mở Cài đặt AI (Văn phòng AI)');

    const modeBefore = localStorage.getItem('taskmate_theme');
    fireEvent.click(themeToggle);
    await waitFor(() => {
      expect(localStorage.getItem('taskmate_theme')).toMatch(/^(dark|light)$/);
      expect(localStorage.getItem('taskmate_theme')).not.toBe(modeBefore);
    });
    expect(themeToggle).toHaveAccessibleName('Chuyển đổi giao diện sáng/tối (Văn phòng AI)');

    fireEvent.click(gear);
    expect(await screen.findByText('AI Settings · tất cả')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Đóng Cài đặt AI'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(composer).toHaveValue('nháp giữ qua office');
    expect(messages.error).not.toHaveBeenCalledWith('Chưa có quyền dùng Chat. Liên hệ admin để được cấp quyền.');
    expect(messages.error).not.toHaveBeenCalledWith('Chính sách thiết bị hết hạn');
    const source = readFileSync(resolve(process.cwd(), 'src/views/AIPopoutView.tsx'), 'utf8');
    expect(source).not.toMatch(/standaloneChat\s*&&\s*\(/);
    expect(source).toContain("? 'unmanaged'");
    expect(source).toContain('devicePolicy={standaloneChat ? undefined : devicePolicy}');

    view.unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    db.close();
    await TaskPlannerDatabase.delete(dbName);
  });
});
