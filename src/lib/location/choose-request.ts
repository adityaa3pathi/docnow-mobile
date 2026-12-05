/** Opens the Choose address screen and resolves with the saved address picked or added (null on back). */
import type { SavedAddress } from '@/lib/checkout/types';

import { routeRequest } from './route-request';

export interface ChooseStart {
    /** The address in use now, marked on its card. */
    selectedId?: string | null;
}

export const chooseRequest = routeRequest<ChooseStart, SavedAddress>('/location/choose');

export function chooseAddress(start: ChooseStart = {}): Promise<SavedAddress | null> {
    return chooseRequest.open(start);
}
