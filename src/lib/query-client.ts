/**
 * The app's React Query client and its link to the phone: coming back to the app counts as window
 * focus (stale queries refetch), and losing the network pauses queries until it returns, when they
 * refetch. Mutations are never retried: a payment or booking must not be sent twice.
 */
import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager, QueryCache, QueryClient, type Query } from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';

import { reportError } from '@/lib/report';

export const QUERY_STALE_MS = 30_000;
export const QUERY_RETRIES = 2;

declare module '@tanstack/react-query' {
    interface Register {
        queryMeta: {
            /** false: this query's failures are expected (a probe) and are not reported. */
            report?: boolean;
        };
    }
}

/** The query's name for a report: its first key part only, never ids, search text or filters. */
export function queryName(query: Pick<Query, 'queryKey'>): string {
    const first = query.queryKey[0];
    return typeof first === 'string' ? first.slice(0, 40) : 'unknown';
}

interface HttpLike {
    isAxiosError?: boolean;
    response?: { status?: number };
}

/**
 * Worth a report: the server failing (5xx), a request the server called malformed (400, 422) or a
 * bug in our own code. Not: being offline, a timeout, a signed-out session, or a 403/404/409/410/429,
 * which the screens already explain and which say nothing is broken.
 */
export function isReportableQueryError(error: unknown): boolean {
    const e = error as HttpLike | null;
    if (!e || typeof e !== 'object') return true;
    if (e.isAxiosError !== true) return true;
    const status = e.response?.status;
    if (!status) return false;
    return status >= 500 || status === 400 || status === 422;
}

/** Reports a query that failed after its retries. The screen shows its own error state as before. */
export function reportQueryError(error: unknown, query: Pick<Query, 'queryKey' | 'meta'>): void {
    if (query.meta?.report === false || !isReportableQueryError(error)) return;
    reportError(error, { area: 'query', level: 'warning', tags: { query: queryName(query) } });
}

export function createQueryClient(): QueryClient {
    return new QueryClient({
        queryCache: new QueryCache({ onError: reportQueryError }),
        defaultOptions: {
            queries: { staleTime: QUERY_STALE_MS, retry: QUERY_RETRIES },
            mutations: { retry: 0 },
        },
    });
}

/**
 * Wires React Query to AppState (focus) and NetInfo (online). Call once at startup; returns a
 * function that unhooks both (for tests).
 */
export function connectQueryManagers(): () => void {
    focusManager.setEventListener((setFocused) => {
        const sub = AppState.addEventListener('change', (state: AppStateStatus) => setFocused(state === 'active'));
        return () => sub.remove();
    });
    onlineManager.setEventListener((setOnline) =>
        // Unknown (null) counts as online, so the first screens don't wait for NetInfo's first answer.
        NetInfo.addEventListener((state) => setOnline(state.isConnected !== false)),
    );
    return () => {
        focusManager.setEventListener(() => () => {});
        onlineManager.setEventListener(() => () => {});
    };
}
