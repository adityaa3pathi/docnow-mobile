import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadUpdateIfAny, OTA_CHECK_INTERVAL_MS, useOtaUpdates } from '@/hooks/use-ota-updates';
import { cleanup, flush, renderHook } from '@/test-utils/render';

const updates = vi.hoisted(() => ({
  isEnabled: true,
  checkForUpdateAsync: vi.fn(),
  fetchUpdateAsync: vi.fn(),
  reloadAsync: vi.fn(),
}));
vi.mock('expo-updates', () => updates);

const active = vi.hoisted(() => ({ onReturn: undefined as undefined | (() => void) }));
vi.mock('@/hooks/use-app-active', () => ({
  useAppActive: (fn?: () => void) => {
    active.onReturn = fn;
    return true;
  },
}));

beforeEach(() => {
  updates.isEnabled = true;
  updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true });
  updates.fetchUpdateAsync.mockResolvedValue({ isNew: true });
});
afterEach(cleanup);

describe('downloadUpdateIfAny', () => {
  it('downloads an available update for the next start and never reloads', async () => {
    expect(await downloadUpdateIfAny()).toBe(true);
    expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('does nothing when there is no update', async () => {
    updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false });
    expect(await downloadUpdateIfAny()).toBe(false);
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
  });

  it('does nothing in builds without updates (development, Expo Go)', async () => {
    updates.isEnabled = false;
    expect(await downloadUpdateIfAny()).toBe(false);
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it('never throws when offline', async () => {
    updates.checkForUpdateAsync.mockRejectedValue(new Error('offline'));
    expect(await downloadUpdateIfAny()).toBe(false);
  });
});

describe('useOtaUpdates', () => {
  it('checks on a return to the foreground at most once an hour', async () => {
    let now = 1_000_000;
    await renderHook(() => useOtaUpdates(() => now), ({ children }) => children);

    // The native launch check just ran, so an early return does nothing.
    now += 5 * 60 * 1000;
    await act(async () => active.onReturn?.());
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();

    now += OTA_CHECK_INTERVAL_MS;
    await act(async () => active.onReturn?.());
    await flush();
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    now += 60 * 1000;
    await act(async () => active.onReturn?.());
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });
});
