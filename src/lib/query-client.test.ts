/**
 * React Query on a phone: coming back to the app and getting the network back refetch stale
 * queries, mutations are never retried (a payment must not be sent twice), and failed queries
 * that the screens show as errors are also reported.
 */
import { focusManager, MutationObserver, onlineManager, QueryObserver, type QueryClient } from '@tanstack/react-query';
import * as Sentry from '@sentry/react-native';
import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initReporting, resetReportingForTests } from '@/lib/report';
import { connectQueryManagers, createQueryClient, isReportableQueryError, QUERY_RETRIES, QUERY_STALE_MS, queryName } from './query-client';

const listeners = vi.hoisted(() => ({
  appState: [] as ((s: string) => void)[],
  netInfo: [] as ((s: { isConnected: boolean | null }) => void)[],
}));
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-native')>()),
  AppState: {
    currentState: 'active',
    addEventListener: (_: string, fn: (s: string) => void) => {
      listeners.appState.push(fn);
      return { remove: () => (listeners.appState = listeners.appState.filter((l) => l !== fn)) };
    },
  },
}));
vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: (fn: (s: { isConnected: boolean | null }) => void) => {
      listeners.netInfo.push(fn);
      return () => (listeners.netInfo = listeners.netInfo.filter((l) => l !== fn));
    },
  },
}));

const appState = (s: string) => listeners.appState.forEach((l) => l(s));
const network = (isConnected: boolean | null) => listeners.netInfo.forEach((l) => l({ isConnected }));
const tick = () => new Promise((r) => setTimeout(r, 0));

const httpError = (status: number) =>
  new AxiosError('fail', 'ERR', { headers: new AxiosHeaders(), url: '/api/x' }, null, { status, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data: { name: 'Asha' } });

let client: QueryClient;
let disconnect: () => void;
let unsubscribe: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  disconnect = connectQueryManagers();
  client = createQueryClient();
  client.mount();
});
afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
  client.unmount();
  client.clear();
  disconnect();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
  resetReportingForTests();
});

async function observe(queryFn: () => Promise<unknown>) {
  const observer = new QueryObserver(client, { queryKey: ['bookings', 'bk_123'], queryFn });
  unsubscribe = observer.subscribe(() => {});
  await vi.waitFor(() => expect(observer.getCurrentResult().status).not.toBe('pending'));
  return observer;
}

describe('defaults', () => {
  it('queries are fresh for 30 s and retry twice; mutations never retry', () => {
    const defaults = client.getDefaultOptions();
    expect(QUERY_STALE_MS).toBe(30_000);
    expect(defaults.queries).toMatchObject({ staleTime: 30_000, retry: QUERY_RETRIES });
    expect(QUERY_RETRIES).toBe(2);
    expect(defaults.mutations).toMatchObject({ retry: 0 });
  });
});

describe('focus (AppState)', () => {
  it('refetches stale queries when the app comes back to the foreground', async () => {
    const queryFn = vi.fn(async () => 'ok');
    await observe(queryFn);
    expect(queryFn).toHaveBeenCalledTimes(1);

    appState('background');
    vi.setSystemTime(Date.now() + QUERY_STALE_MS + 1);
    appState('active');
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
  });

  it('does not refetch data that is still fresh', async () => {
    const queryFn = vi.fn(async () => 'ok');
    await observe(queryFn);
    appState('background');
    vi.setSystemTime(Date.now() + 5_000);
    appState('active');
    await tick();
    expect(queryFn).toHaveBeenCalledTimes(1);
  });
});

describe('online (NetInfo)', () => {
  it('refetches stale queries when the network comes back', async () => {
    const queryFn = vi.fn(async () => 'ok');
    await observe(queryFn);
    network(false);
    expect(onlineManager.isOnline()).toBe(false);
    vi.setSystemTime(Date.now() + QUERY_STALE_MS + 1);
    network(true);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
  });

  it('treats an unknown connection as online', () => {
    network(null);
    expect(onlineManager.isOnline()).toBe(true);
  });
});

describe('mutations', () => {
  it('are sent once, even when they fail', async () => {
    const mutationFn = vi.fn(async () => {
      throw httpError(503);
    });
    const observer = new MutationObserver(client, { mutationFn });
    await expect(observer.mutate()).rejects.toBeTruthy();
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });
});

describe('query error reports', () => {
  beforeEach(() => {
    initReporting({ dsn: 'https://key@o1.ingest.sentry.io/2', dev: false, test: false, buildProfile: 'production' });
    vi.mocked(Sentry.captureException).mockClear();
  });

  it('reports a server failure once, after the retries, named by its first key part only', async () => {
    client.setQueryDefaults(['bookings'], { retry: 0 });
    const scope = { setLevel: vi.fn(), setTags: vi.fn(), setContext: vi.fn() };
    vi.mocked(Sentry.withScope).mockImplementationOnce(((fn: (s: typeof scope) => void) => fn(scope)) as never);
    const observer = await observe(async () => {
      throw httpError(500);
    });
    // The screen still gets its error state, as before.
    expect(observer.getCurrentResult().status).toBe('error');
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(scope.setTags).toHaveBeenCalledWith(expect.objectContaining({ area: 'query', query: 'bookings', http_status: '500' }));
  });

  it('does not report being offline, a timeout or answers the screens already explain', () => {
    expect(isReportableQueryError(new AxiosError('Network Error', 'ERR_NETWORK'))).toBe(false);
    expect(isReportableQueryError(httpError(401))).toBe(false);
    expect(isReportableQueryError(httpError(404))).toBe(false);
    expect(isReportableQueryError(httpError(500))).toBe(true);
    expect(isReportableQueryError(httpError(400))).toBe(true);
    expect(isReportableQueryError(new TypeError('x is undefined'))).toBe(true);
  });

  it('names a query by its first key part, never ids or search text', () => {
    expect(queryName({ queryKey: ['doctors', { q: 'Asha Verma' }] })).toBe('doctors');
    expect(queryName({ queryKey: [{ q: 'x' }] })).toBe('unknown');
  });
});
