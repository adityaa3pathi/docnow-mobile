import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderHook, waitFor } from '@/test-utils/render';

import { cartApi } from './api';
import { useAddByCode, useCart } from './use-cart';

let uuid = 0;
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++uuid}` }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('@/hooks/use-app-active', () => ({ useAppActive: () => {} }));

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('useAddByCode', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await cleanup();
  });

  it('retries a failed add with the same key, and takes a new key after a success', async () => {
    vi.spyOn(cartApi, 'get').mockResolvedValue({ id: 'cart-1', userId: 'u-1', items: [] });
    const add = vi
      .spyOn(cartApi, 'add')
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValue({ message: 'ok' });
    const { result } = await renderHook(() => useAddByCode(), wrapper());

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current('CBC');
    });
    expect(ok).toBe(false);
    await act(async () => {
      ok = await result.current('CBC');
    });
    expect(ok).toBe(true);
    await act(async () => {
      await result.current('CBC');
    });

    const keys = add.mock.calls.map(([, opts]) => opts.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('refreshes the one shared cart, so every badge sees the new line', async () => {
    let items: { id: string; testCode: string; testName: string; price: number }[] = [];
    vi.spyOn(cartApi, 'get').mockImplementation(async () => ({ id: 'cart-1', userId: 'u-1', items }));
    vi.spyOn(cartApi, 'add').mockImplementation(async (testCode) => {
      items = [...items, { id: `i-${items.length}`, testCode, testName: testCode, price: 100 }];
      return {};
    });
    const { result } = await renderHook(() => ({ add: useAddByCode(), cart: useCart() }), wrapper());

    await waitFor(() => expect(result.current.cart.loading).toBe(false));
    await act(async () => {
      await result.current.add('LIPID');
    });
    await waitFor(() => expect(result.current.cart.count).toBe(1));
  });
});
