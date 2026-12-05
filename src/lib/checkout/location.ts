// The only checkout file that touches expo-location, so the tested files stay free of native code.
import * as Location from 'expo-location';

import { formatPlace, placeFromServer, type PickedPlace } from './address';
import { location } from './api';

export type Position = { latitude: number; longitude: number };

export type PositionResult =
    | { kind: 'position'; position: Position }
    /** `canAskAgain` false means Android won't show the prompt again: only Settings can allow it. */
    | { kind: 'denied'; canAskAgain: boolean }
    | { kind: 'gps-off' }
    | { kind: 'unavailable' };

/** Asks once, then reads the phone's position. A refusal is a plain answer, never an error. */
export async function currentPosition(): Promise<PositionResult> {
    try {
        const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return { kind: 'denied', canAskAgain: canAskAgain !== false };
        if (!(await Location.hasServicesEnabledAsync())) return { kind: 'gps-off' };
        const reading = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        return { kind: 'position', position: { latitude: reading.coords.latitude, longitude: reading.coords.longitude } };
    } catch {
        return { kind: 'unavailable' };
    }
}

/** Android's "turn on location" dialog. Resolves false when the person says no (or on iOS, which has none). */
export async function turnOnGps(): Promise<boolean> {
    try {
        await Location.enableNetworkProviderAsync();
        return await Location.hasServicesEnabledAsync();
    } catch {
        return false;
    }
}

/**
 * Names the pinned point: Google through the server first (like the website), the phone's own
 * geocoder when that has no pincode. Null (or an empty pincode) means the person types it.
 */
export async function describePosition(position: Position): Promise<PickedPlace | null> {
    let google: PickedPlace | null = null;
    try {
        google = placeFromServer(await location.reverse(position.latitude, position.longitude));
        if (google?.pincode) return google;
    } catch {
        // Offline, rate-limited or nothing there: try the phone.
    }
    try {
        const [found] = await Location.reverseGeocodeAsync(position);
        const phone = found ? formatPlace(found) : null;
        if (phone?.pincode) return phone;
        // Neither has a pincode: Google's name is still the better one to show.
        return google ?? phone;
    } catch {
        return google;
    }
}

/**
 * Where the phone is, only if location is already allowed and on: never asks, never shows a dialog.
 * For showing how far saved addresses are; null when unknown.
 */
const QUIET_FIX_MS = 5000;

export async function quietPosition(): Promise<Position | null> {
    try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== 'granted' || !(await Location.hasServicesEnabledAsync())) return null;
        const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
        // No cached fix: a fresh one, but never wait long for it (it only adds distances).
        const reading =
            last ??
            (await Promise.race([
                Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), QUIET_FIX_MS)),
            ]));
        return reading ? { latitude: reading.coords.latitude, longitude: reading.coords.longitude } : null;
    } catch {
        return null;
    }
}
