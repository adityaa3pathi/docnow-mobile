/**
 * Hands the full-screen map's answer back to whoever opened it. A route can't return a value, so the
 * opener awaits `pickLocation()` and the map screen settles it: with the spot on "Confirm location",
 * with null when the person backs out (the screen settles null when it unmounts).
 */
import { router } from 'expo-router';

import type { PickedPlace } from './address';

export interface Point {
    latitude: number;
    longitude: number;
}

export interface PickStart {
    /** Where to open the map, such as a saved address being edited. Without it the map finds the phone. */
    point?: Point | null;
}

export interface PickedSpot extends Point {
    place: PickedPlace;
}

interface Request {
    start: PickStart;
    resolve: (spot: PickedSpot | null) => void;
}

let pending: Request | null = null;

export function pickLocation(start: PickStart = {}): Promise<PickedSpot | null> {
    // A second open (double tap) cancels the first, so no opener waits forever.
    pending?.resolve(null);
    return new Promise((resolve) => {
        pending = { start, resolve };
        router.push('/location/pick');
    });
}

/** The open request, for the map screen to read `start` from; null when reached some other way. */
export function openPick(): Readonly<Request> | null {
    return pending;
}

/** Answers null, but only if `request` is still the open one: a closing screen never cancels a newer open. */
export function cancelPick(request: Readonly<Request> | null) {
    if (request && request === pending) finishPick(null);
}

/** Settles the open request once; later calls do nothing. */
export function finishPick(spot: PickedSpot | null) {
    const open = pending;
    pending = null;
    open?.resolve(spot);
}
