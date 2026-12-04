import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * State for a pull-to-refresh control that spins only for a pull the person made.
 *
 * Wiring `refreshing` to React Query's `isRefetching` also spins it for background refetches
 * (app back in the foreground, polling, another screen invalidating the query), so the spinner
 * appears with no pull. Use as `<RefreshControl {...usePullRefresh(() => q.refetch())} />`.
 */
export function usePullRefresh(refresh: () => unknown) {
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(refresh);
  const mounted = useRef(true);

  useEffect(() => {
    latest.current = refresh;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await latest.current();
    } catch {
      // The screen shows its own error state; the spinner just stops.
    } finally {
      if (mounted.current) setRefreshing(false);
    }
  }, []);

  return { refreshing, onRefresh };
}
