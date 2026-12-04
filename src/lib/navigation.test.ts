import { router } from 'expo-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NAV_GUARD_MS, pushOnce, resetNavGuard, safeBack } from './navigation';

vi.mock('expo-router', () => ({ router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  resetNavGuard();
});

describe('pushOnce', () => {
  it('opens a screen once for a double tap', () => {
    pushOnce('/account/family');
    pushOnce('/account/family');
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('opens the next screen once the double-tap window has passed', () => {
    pushOnce('/account/family');
    vi.advanceTimersByTime(NAV_GUARD_MS);
    pushOnce('/account/wallet');
    expect(router.push).toHaveBeenCalledTimes(2);
    expect(router.push).toHaveBeenLastCalledWith('/account/wallet');
  });
});

describe('safeBack', () => {
  it('goes back when there is somewhere to go', () => {
    vi.mocked(router.canGoBack).mockReturnValue(true);
    safeBack();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('opens Home when the screen was opened from a link with no history', () => {
    vi.mocked(router.canGoBack).mockReturnValue(false);
    safeBack();
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/(tabs)');
  });

  it('opens the given screen instead of Home when one is named', () => {
    vi.mocked(router.canGoBack).mockReturnValue(false);
    safeBack('/(tabs)/tests');
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/tests');
  });
});
