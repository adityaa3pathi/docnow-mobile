/**
 * Feature flags (dark launch). The server's `GET /api/features` says which unlaunched features this
 * person may see: a flag is on when it is switched on for everyone, or the person is a super admin
 * or on the flag's tester list. While a flag is off the server answers that feature's routes with a
 * 404, so the app must not show its screens or call its APIs.
 *
 * Rules here:
 * - Everything starts OFF. A cached last answer (AsyncStorage, per account) is used until the
 *   server answers, so a tester's Consult tab doesn't blink on each launch. Sign-out deletes it.
 * - Only `true` turns a flag on; a missing key, a non-boolean or an unknown body is off.
 * - Asked again on sign-in, sign-out, account switch and each return to the foreground.
 * - `sessionRejected`: a token went with the request but the server refused it (an expired access
 *   token after a night in the background). The answer is the logged-out one, so it is not used:
 *   the normal refresh runs (any authed call does it), then the flags are asked again.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAppActive } from '@/hooks/use-app-active';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { USER_KEYS } from '@/lib/storage-keys';

export const FEATURE_KEYS = ['consult', 'push_campaigns'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
export type Features = Record<FeatureKey, boolean>;

export const ALL_OFF: Features = Object.freeze({ consult: false, push_campaigns: false });

export type FeaturesAnswer = { features: Features; sessionRejected: boolean };

/** Reads the server's answer. Anything other than `true` is off, and unknown keys are dropped. */
export function parseFeatures(body: unknown): FeaturesAnswer {
  const raw = body && typeof body === 'object' ? (body as { features?: unknown; sessionRejected?: unknown }) : {};
  const flags = raw.features && typeof raw.features === 'object' ? (raw.features as Record<string, unknown>) : {};
  const features = { ...ALL_OFF };
  for (const key of FEATURE_KEYS) features[key] = flags[key] === true;
  return { features, sessionRejected: raw.sessionRejected === true };
}

/** Thrown when the session could not be renewed; the last good answer stays in use. */
export class FeaturesSessionError extends Error {}

/**
 * The flags for whoever is signed in on this phone. On `sessionRejected` it renews the session
 * through the API client's normal 401 → refresh path (`/api/auth/me`), then asks once more. If
 * the session is really gone, that path signs the person out and the provider asks again as
 * logged out.
 */
export async function fetchFeatures(signal?: AbortSignal): Promise<Features> {
  const first = parseFeatures((await api.get('/api/features', { signal })).data);
  if (!first.sessionRejected) return first.features;
  try {
    await api.get('/api/auth/me', { signal });
  } catch (e) {
    // Only a refused session is "gone" (the client has signed the person out by then); a network
    // or server fault is passed on as it is.
    if (isAxiosError(e) && e.response?.status === 401) throw new FeaturesSessionError('Session could not be renewed');
    throw e;
  }
  const second = parseFeatures((await api.get('/api/features', { signal })).data);
  if (second.sessionRejected) throw new FeaturesSessionError('Session still refused');
  return second.features;
}

// ── Cache ──

export const FEATURES_CACHE_KEY = USER_KEYS.featuresCache;
type Cached = { userId: string; features: Features };

export async function readCachedFeatures(userId: string): Promise<Features | null> {
  try {
    const raw = await AsyncStorage.getItem(FEATURES_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as Partial<Cached>;
    // Another account's answer is never used: testers differ per person.
    if (cached?.userId !== userId) return null;
    return parseFeatures({ features: cached.features }).features;
  } catch {
    return null;
  }
}

export async function writeCachedFeatures(userId: string, features: Features): Promise<void> {
  try {
    await AsyncStorage.setItem(FEATURES_CACHE_KEY, JSON.stringify({ userId, features } satisfies Cached));
  } catch {
    // A cache that can't be written only costs the next launch a moment with flags off.
  }
}

export async function clearCachedFeatures(): Promise<void> {
  try {
    await AsyncStorage.removeItem(FEATURES_CACHE_KEY);
  } catch {
    // Nothing to do: the cached answer is tagged with its account, so no one else can use it.
  }
}

// ── Provider and hook ──

export const featuresKey = (userId: string | null) => ['features', userId ?? 'signed-out'] as const;

export type FeaturesState = Features & {
  /** True once there is an answer for this person (from the server or this phone's cache). */
  ready: boolean;
  /** No answer yet and none on the way (the first ask failed): screens offer a retry. */
  failed: boolean;
  refetch: () => void;
};

type Tagged = { userId: string | null; features: Features };

const FeaturesContext = createContext<FeaturesState | null>(null);

const OFF_STATE: FeaturesState = { ...ALL_OFF, ready: true, failed: false, refetch: () => {} };
const ON_STATE: FeaturesState = { consult: true, push_campaigns: true, ready: true, failed: false, refetch: () => {} };

/**
 * Outside a FeaturesProvider every flag is off. Screen tests render screens without the provider
 * and expect launched features, so vitest.setup.ts sets `__DOCNOW_FEATURES_ON_WITHOUT_PROVIDER__`
 * (a global, so the setup file needn't import this module ahead of the tests' mocks).
 */
function withoutProvider(): FeaturesState {
  return (globalThis as { __DOCNOW_FEATURES_ON_WITHOUT_PROVIDER__?: boolean }).__DOCNOW_FEATURES_ON_WITHOUT_PROVIDER__ ? ON_STATE : OFF_STATE;
}

export function FeaturesProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();

  // The current account, read when an answer arrives, so a late answer for an earlier account is
  // dropped instead of shown to the next one.
  const current = useRef(userId);
  useEffect(() => {
    current.current = userId;
  }, [userId]);

  const query = useQuery({
    queryKey: featuresKey(userId),
    queryFn: async ({ signal }): Promise<Tagged> => {
      const askedFor = userId;
      const features = await fetchFeatures(signal);
      // A replaced ask (newer one started) or another account by now: shown to no one, not cached.
      // The answer stays tagged with its account, and only the current account's answer is read.
      if (askedFor && !signal.aborted && current.current === askedFor) void writeCachedFeatures(askedFor, features);
      return { userId: askedFor, features };
    },
    enabled: !loading,
    // Flags change rarely and the server caches them for up to 30 s; foreground returns ask again.
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  // This phone's last answer for the signed-in account, until the server's arrives.
  const [cached, setCached] = useState<Tagged | null>(null);
  const [cacheRead, setCacheRead] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (loading) return;
    let alive = true;
    if (!userId) {
      // Signed out: the last account's answer goes, and logged-out flags are never cached. (The
      // held copy needs no reset: it is tagged with its account and read only for that account.)
      void clearCachedFeatures();
      return;
    }
    void readCachedFeatures(userId).then((features) => {
      if (!alive) return;
      setCached(features ? { userId, features } : null);
      setCacheRead(userId);
    });
    return () => {
      alive = false;
    };
  }, [userId, loading]);

  const { refetch: refetchQuery } = query;
  const refetch = useCallback(() => void refetchQuery(), [refetchQuery]);
  // Back in front: a flag may have been switched while the app slept.
  useAppActive(() => {
    if (!loading) void queryClient.invalidateQueries({ queryKey: featuresKey(current.current) });
  });

  const fresh = query.data && query.data.userId === userId ? query.data.features : null;
  const stored = cached && cached.userId === userId ? cached.features : null;
  const features = fresh ?? stored ?? ALL_OFF;
  // Not ready while the cache read or the first ask for this account is still running.
  const waiting = loading || (!!userId && cacheRead !== userId) || query.isPending;
  const ready = !!fresh || !!stored || !waiting;
  const failed = ready && !fresh && !stored && query.isError;

  const value = useMemo<FeaturesState>(
    () => ({ ...features, ready, failed, refetch }),
    [features, ready, failed, refetch],
  );
  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>;
}

/** The flags for the signed-in person. All off until the first answer (or cached answer). */
export function useFeatures(): FeaturesState {
  return useContext(FeaturesContext) ?? withoutProvider();
}

/** True when the consult module is on for this person. */
export const useConsultOn = () => useFeatures().consult;
