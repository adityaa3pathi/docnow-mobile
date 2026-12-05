/** Opens the full-screen place search and resolves with the picked place (null on back). */
import type { FoundPlace } from '@/lib/checkout/api';
import type { Point } from '@/lib/checkout/pick-request';

import { routeRequest } from './route-request';

export interface SearchStart {
    /** Where the map or the person is, so nearby places come first. */
    near?: Point | null;
}

export interface SearchPick {
    place: FoundPlace;
}

export const searchRequest = routeRequest<SearchStart, SearchPick>('/location/search');

export function searchPlace(start: SearchStart = {}): Promise<SearchPick | null> {
    return searchRequest.open(start);
}
