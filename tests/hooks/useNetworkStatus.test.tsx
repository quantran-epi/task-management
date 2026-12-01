import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useNetworkStatus } from '../../src/hooks/useNetworkStatus';
import * as AriaLive from '../../src/components/common/AriaLiveRegion';

// The hook reads `useMessage()` from the UI barrel (the App-context hook), not the static
// `antd.message`, so the stub has to sit on that hook — patching `antd` alone never fires.
const { messageStub } = vi.hoisted(() => ({
  messageStub: {
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/components/ui')>();
  return {
    ...actual,
    useMessage: () => messageStub,
  };
});


describe('useNetworkStatus hook', () => {
  let announceSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    announceSpy = vi.spyOn(AriaLive, 'announceToScreenReader').mockImplementation(() => {});
  });

  afterEach(() => {
    announceSpy.mockRestore();
  });

  it('initializes with navigator.onLine value', () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const { result } = renderHook(() => useNetworkStatus());
    expect(result.current).toBe(true);
  });

  it('updates state and notifies on transitioning offline', () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const { result } = renderHook(() => useNetworkStatus());

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(result.current).toBe(false);
    expect(messageStub.warning).toHaveBeenCalledWith('Đang làm việc ngoại tuyến, dữ liệu lưu cục bộ');
    expect(announceSpy).toHaveBeenCalledWith(
      'Đang làm việc ngoại tuyến. Tất cả dữ liệu được lưu an toàn trong máy.'
    );
  });

  it('updates state and notifies on transitioning online', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const { result } = renderHook(() => useNetworkStatus());

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(result.current).toBe(true);
    expect(messageStub.success).toHaveBeenCalledWith('Đã kết nối lại mạng');
    expect(announceSpy).toHaveBeenCalledWith(
      'Đã kết nối lại mạng. Ứng dụng đang hoạt động trực tuyến.'
    );
  });
});
