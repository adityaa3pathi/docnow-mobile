/**
 * Hands the full-screen map's answer back to whoever opened it. A route can't return a value, so the
 * opener awaits `pickLocation()` and the map screen settles it: with the spot on "Confirm location",
 * with null when the person backs out (the screen settles null when it unmounts).
 */
import { routeRequest } from '@/lib/location/route-request';

import type { PickedPlace } from './address';
import type { SavedAddress } from './types';

export interface Point {
    latitude: number;
    longitude: number;
}

export interface PickStart {
    /** Where to open the map, such as a saved address being edited. Without it the map finds the phone. */
    point?: Point | null;
    /** The name `point` already has (a search pick), so the map doesn't look it up again. */
    place?: PickedPlace | null;
    /**
     * Confirm opens the details step (house, landmark, label) and saves the address there; the answer
     * then carries `saved`. `edit` is the saved address being changed (the server gives it a new id).
     */
    details?: { edit?: SavedAddress | null } | null;
}

export interface PickedSpot extends Point {
    place: PickedPlace;
    /** The address the details step saved (only when opened with `details`). */
    saved?: SavedAddress;
}

const pick = routeRequest<PickStart, PickedSpot>('/location/pick');

export function pickLocation(start: PickStart = {}): Promise<PickedSpot | null> {
    return pick.open(start);
}

/** The open request, for the map screen to read `start` from; null when reached some other way. */
export const openPick = pick.current;

/** Answers null, but only if `request` is still the open one: a closing screen never cancels a newer open. */
export const cancelPick = pick.cancel;

/** Settles the open request once; later calls do nothing. */
export const finishPick = pick.finish;
