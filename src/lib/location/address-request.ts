/**
 * Add or edit a saved address: the full-screen map, then the details step over it. Resolves with the
 * saved address, or null when the person backs out. An edit comes back with a NEW id (the server
 * replaces the row), so callers move their selected / default / preferred marks to it.
 */
import { centreFor, DEFAULT_CENTRE, placeFromServer } from '@/lib/checkout/address';
import { pickLocation, type PickStart } from '@/lib/checkout/pick-request';
import type { SavedAddress } from '@/lib/checkout/types';

export async function addAddress(start: Omit<PickStart, 'details'> = {}): Promise<SavedAddress | null> {
    const spot = await pickLocation({ ...start, details: {} });
    return spot?.saved ?? null;
}

/** Opens the map at the address (named as saved, so the map doesn't rename it) with its details prefilled. */
export async function editAddress(address: SavedAddress): Promise<SavedAddress | null> {
    const spot = await pickLocation(editStart(address));
    return spot?.saved ?? null;
}

export function editStart(address: SavedAddress): PickStart {
    const point = centreFor(address);
    // No usable coordinates (missing or 0,0): find the phone and name that spot instead.
    if (point === DEFAULT_CENTRE) return { details: { edit: address } };
    // Only Google's own address names the spot: an older row's line1 is house details, not a place.
    const place = placeFromServer({ formattedAddress: address.formattedAddress ?? '', city: address.city, pincode: address.pincode });
    return { point, place, details: { edit: address } };
}
