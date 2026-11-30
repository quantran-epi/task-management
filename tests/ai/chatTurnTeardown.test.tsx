import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { useTeamRunTeardown } from '../../src/hooks/useTeamRunTeardown';
import * as registryModule from '../../src/components/ai/runtime/conversationRuntimeRegistry';
import * as teamRunManager from '../../src/services/ai/office/teamRunManager';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('app exit tears down every chat turn', () => {
  it('pagehide aborts every conversation with app-exit, then disposes team runs', () => {
    const abortAllSpy = vi.spyOn(registryModule, 'abortAllChatTurns').mockImplementation(() => {});
    const disposeSpy = vi.spyOn(teamRunManager, 'disposeAllRuns').mockResolvedValue();

    const Harness = () => {
      useTeamRunTeardown();
      return null;
    };
    render(<Harness />);
    window.dispatchEvent(new Event('pagehide'));

    expect(abortAllSpy).toHaveBeenCalledWith('app-exit');
    expect(disposeSpy).toHaveBeenCalledWith('app-exit');
  });

  it('unmount removes the pagehide listener', () => {
    const abortAllSpy = vi.spyOn(registryModule, 'abortAllChatTurns').mockImplementation(() => {});
    vi.spyOn(teamRunManager, 'disposeAllRuns').mockResolvedValue();

    const Harness = () => {
      useTeamRunTeardown();
      return null;
    };
    const { unmount } = render(<Harness />);
    unmount();
    window.dispatchEvent(new Event('pagehide'));

    expect(abortAllSpy).not.toHaveBeenCalled();
  });
});
