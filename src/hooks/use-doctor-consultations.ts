import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { doctor } from '@/lib/consult/api';
import { mergePages } from '@/lib/consult/doctorConsultations';
import { historyParams, NO_FILTERS, type HistoryFilters } from '@/lib/consult/historyFilters';

/**
 * One list per scope and search. The server gives a cursor while more rows remain; the search is
 * part of the key, so a "Load more" page always belongs to the list on screen.
 */
export function useDoctorConsultations(scope: 'upcoming' | 'past', filters: HistoryFilters = NO_FILTERS, enabled = true) {
  const params = historyParams(filters);
  const query = useInfiniteQuery({
    queryKey: ['doctor', 'consultations', scope, params],
    queryFn: ({ pageParam }) => doctor.consultations(scope, pageParam, params),
    enabled,
    // A new search keeps the last results on screen until its own arrive, instead of a blank list.
    placeholderData: keepPreviousData,
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });
  return { ...query, items: mergePages(query.data?.pages ?? []) };
}
