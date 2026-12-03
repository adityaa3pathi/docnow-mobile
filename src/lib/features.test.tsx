import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, useLayoutEffect, useState, type Context, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/api';
import {
  ALL_OFF,
  FEATURES_CACHE_KEY,
  FeaturesProvider,
  fetchFeatures,
  parseFeatures,
  useFeatures,
  type FeaturesState,
} from '@/lib/features';
import { cleanup, deferred, render } from '@/test-utils/render';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const store = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => store.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => void store.set(k, v)),
    removeItem: vi.fn(async (k: string) => void store.delete(k)),
  },
}));

// The signed-in account, switched by the tests through a context the mocked useAuth reads.
type AuthUser = { id: string } | null;
vi.mock('@/lib/auth', async () => {
  const { createContext, useContext } = await import('react');
  const TestAuth = createContext<{ user: AuthUser; loading: boolean }>({ user: null, loading: false });
  return { TestAuth, useAuth: () => useContext(TestAuth) };
});
const { TestAuth } = (await import('@/lib/auth')) as unknown as { TestAuth: Context<{ user: AuthUser; loading: boolean }> };
const auth = { set: null as null | ((u: AuthUser) => void) };

const appActive = vi.hoisted(() => ({ onReturn: undefined as undefined | (() => void) }));
vi.mock('@/hooks/use-app-active', () => ({
  useAppActive: (fn?: () => void) => {
    appActive.onReturn = fn;
    return true;
  },
}));

const get = vi.mocked(api.get);
const answer = (features: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ data: { features, ...extra } });

/** React Query hands results over on a timer, so each settle runs a few timer turns. */
async function settle(turns = 3) {
  for (let i = 0; i < turns; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

const seen: { flags: FeaturesState | null } = { flags: null };
function Probe() {
  const flags = useFeatures();
  useLayoutEffect(() => {
    seen.flags = flags;
  });
  return null;
}

/** Mounts the provider with an account switcher the test can drive. */
async function mount(user: AuthUser, client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })) {
  function Harness({ children }: { children: ReactNode }) {
    const [u, setU] = useState<AuthUser>(user);
    useLayoutEffect(() => {
      auth.set = setU;
    }, []);
    return (
      <TestAuth.Provider value={{ user: u, loading: false }}>
        <FeaturesProvider>{children}</FeaturesProvider>
      </TestAuth.Provider>
    );
  }
  const ui = await render(
    <QueryClientProvider client={client}>
      <Harness>
        <Probe />
      </Harness>
    </QueryClientProvider>,
  );
  return { ui, client, switchTo: async (u: AuthUser) => act(async () => auth.set?.(u)) };
}

beforeEach(() => {
  store.clear();
  get.mockReset();
  seen.flags = null;
});
afterEach(cleanup);

describe('parseFeatures', () => {
  it('turns a flag on only for a literal true', () => {
    expect(parseFeatures({ features: { consult: true, push_campaigns: false } }).features).toEqual({ consult: true, push_campaigns: false });
    expect(parseFeatures({ features: { consult: 'true', push_campaigns: 1 } }).features).toEqual(ALL_OFF);
  });

  it('reads unknown bodies, missing keys and extra keys as off', () => {
    for (const body of [null, undefined, 'x', 42, [], {}, { features: null }, { features: 'on' }, { features: { other: true } }]) {
      expect(parseFeatures(body).features).toEqual(ALL_OFF);
    }
    expect(parseFeatures({ features: { consult: true, surprise: true } }).features).toEqual({ consult: true, push_campaigns: false });
  });

  it('reads sessionRejected only when it is true', () => {
    expect(parseFeatures({ features: {}, sessionRejected: true }).sessionRejected).toBe(true);
    expect(parseFeatures({ features: {}, sessionRejected: 'yes' }).sessionRejected).toBe(false);
  });
});

describe('fetchFeatures', () => {
  it('asks GET /api/features through the API client', async () => {
    get.mockResolvedValueOnce(answer({ consult: true }));
    await expect(fetchFeatures()).resolves.toEqual({ consult: true, push_campaigns: false });
    expect(get).toHaveBeenCalledWith('/api/features', { signal: undefined });
  });

  it('on sessionRejected runs the normal refresh (an authed call), then asks again', async () => {
    get
      .mockResolvedValueOnce(answer({ consult: false }, { sessionRejected: true }))
      .mockResolvedValueOnce({ data: { user: { id: 'u1' } } })
      .mockResolvedValueOnce(answer({ consult: true }));
    await expect(fetchFeatures()).resolves.toEqual({ consult: true, push_campaigns: false });
    expect(get.mock.calls.map((c) => c[0])).toEqual(['/api/features', '/api/auth/me', '/api/features']);
  });

  it('does not use the logged-out answer when the session could not be renewed', async () => {
    const refused = Object.assign(new Error('401'), { isAxiosError: true, response: { status: 401 } });
    get.mockResolvedValueOnce(answer({}, { sessionRejected: true })).mockRejectedValueOnce(refused);
    await expect(fetchFeatures()).rejects.toThrow('Session could not be renewed');
  });

  it('passes a network fault during the renewal on as it is', async () => {
    const offline = new Error('Network Error');
    get.mockResolvedValueOnce(answer({}, { sessionRejected: true })).mockRejectedValueOnce(offline);
    await expect(fetchFeatures()).rejects.toBe(offline);
  });
});

describe('FeaturesProvider', () => {
  it('starts all off and not ready, then shows the answer and caches it for the account', async () => {
    const reply = deferred<{ data: unknown }>();
    get.mockReturnValueOnce(reply.promise as never);
    await mount({ id: 'u1' });
    expect(seen.flags).toMatchObject({ consult: false, push_campaigns: false, ready: false });

    await act(async () => reply.resolve(answer({ consult: true })));
    await settle();
    expect(seen.flags).toMatchObject({ consult: true, push_campaigns: false, ready: true });
    expect(JSON.parse(store.get(FEATURES_CACHE_KEY)!)).toEqual({ userId: 'u1', features: { consult: true, push_campaigns: false } });
  });

  it('uses the cached answer for the same account until the server answers', async () => {
    store.set(FEATURES_CACHE_KEY, JSON.stringify({ userId: 'u1', features: { consult: true, push_campaigns: true } }));
    const reply = deferred<{ data: unknown }>();
    get.mockReturnValueOnce(reply.promise as never);
    await mount({ id: 'u1' });
    await settle();
    expect(seen.flags).toMatchObject({ consult: true, push_campaigns: true, ready: true });

    // The server switched consult off meanwhile: its answer wins.
    await act(async () => reply.resolve(answer({ push_campaigns: true })));
    await settle();
    expect(seen.flags).toMatchObject({ consult: false, push_campaigns: true });
  });

  it("never uses another account's cached answer", async () => {
    store.set(FEATURES_CACHE_KEY, JSON.stringify({ userId: 'someone-else', features: { consult: true, push_campaigns: true } }));
    get.mockReturnValueOnce(new Promise(() => {}) as never);
    await mount({ id: 'u1' });
    await settle();
    expect(seen.flags).toMatchObject({ consult: false, push_campaigns: false, ready: false });
  });

  it('asks again on account switch and drops a late answer for the earlier account', async () => {
    const forA = deferred<{ data: unknown }>();
    const forB = deferred<{ data: unknown }>();
    get.mockReturnValueOnce(forA.promise as never).mockReturnValueOnce(forB.promise as never);
    const { switchTo } = await mount({ id: 'tester-a' });
    await switchTo({ id: 'user-b' });
    await settle();
    expect(get).toHaveBeenCalledTimes(2);

    // B's answer first, then A's (a tester) arrives late: B must still see consult off.
    await act(async () => forB.resolve(answer({ consult: false })));
    await settle();
    await act(async () => forA.resolve(answer({ consult: true })));
    await settle();
    expect(seen.flags).toMatchObject({ consult: false, ready: true });
    expect(JSON.parse(store.get(FEATURES_CACHE_KEY)!)).toEqual({ userId: 'user-b', features: ALL_OFF });
  });

  it('clears the cached answer on sign-out and asks as logged out', async () => {
    get.mockResolvedValueOnce(answer({ consult: true })).mockResolvedValueOnce(answer({}));
    const { switchTo } = await mount({ id: 'u1' });
    await settle();
    expect(store.has(FEATURES_CACHE_KEY)).toBe(true);

    await switchTo(null);
    await settle();
    expect(store.has(FEATURES_CACHE_KEY)).toBe(false);
    expect(seen.flags).toMatchObject({ consult: false, push_campaigns: false, ready: true });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('asks again each time the app comes back to the front', async () => {
    get.mockResolvedValueOnce(answer({})).mockResolvedValueOnce(answer({ consult: true }));
    await mount({ id: 'u1' });
    await settle();
    expect(seen.flags?.consult).toBe(false);

    await act(async () => appActive.onReturn?.());
    await settle();
    expect(get).toHaveBeenCalledTimes(2);
    expect(seen.flags?.consult).toBe(true);
  });

  it('keeps the last good answer when a later ask fails', async () => {
    get.mockResolvedValueOnce(answer({ consult: true })).mockRejectedValue(new Error('offline'));
    await mount({ id: 'u1' });
    await settle();
    await act(async () => appActive.onReturn?.());
    await settle(5);
    expect(seen.flags).toMatchObject({ consult: true, failed: false });
  });

  it('with no answer at all after a failure: ready, all off, and failed so screens can retry', async () => {
    get.mockRejectedValue(new Error('offline'));
    await mount({ id: 'u1' });
    await settle(6);
    expect(seen.flags).toMatchObject({ consult: false, ready: true, failed: true });
  });
});
