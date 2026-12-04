import { act, type ReactNode } from 'react';
import { Text } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, deferred, flush, render, renderHook } from '@/test-utils/render';
import { usePullRefresh } from '@/hooks/use-pull-refresh';
import { BottomSheet } from './bottom-sheet';

afterEach(cleanup);

const backdrop = () => document.querySelector<HTMLElement>('[aria-label="Close"]');

describe('BottomSheet', () => {
  it('closes on a tap outside the sheet', async () => {
    const onClose = vi.fn();
    await render(
      <BottomSheet onClose={onClose} testID="sheet">
        <Text>Pick an address</Text>
      </BottomSheet>,
    );
    expect(document.body.textContent).toContain('Pick an address');
    await act(async () => backdrop()!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores taps outside a sheet that must be answered', async () => {
    await render(
      <BottomSheet testID="sheet">
        <Text>Instant consult request</Text>
      </BottomSheet>,
    );
    const el = backdrop();
    if (el) await act(async () => el.click());
    expect(document.body.textContent).toContain('Instant consult request');
  });
});

const Wrapper = ({ children }: { children: ReactNode }) => <>{children}</>;

describe('usePullRefresh', () => {
  it('spins only while the pull it started is running', async () => {
    const done = deferred<void>();
    const refetch = vi.fn(() => done.promise);
    const { result } = await renderHook(() => usePullRefresh(refetch), Wrapper);
    expect(result.current.refreshing).toBe(false);

    await act(async () => void result.current.onRefresh());
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(result.current.refreshing).toBe(true);

    await act(async () => done.resolve());
    await flush();
    expect(result.current.refreshing).toBe(false);
  });

  it('stops spinning when the refresh fails', async () => {
    const { result } = await renderHook(() => usePullRefresh(() => Promise.reject(new Error('offline'))), Wrapper);
    await act(async () => void result.current.onRefresh());
    await flush();
    expect(result.current.refreshing).toBe(false);
  });
});
