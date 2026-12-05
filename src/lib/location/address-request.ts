/**
 * Add or edit a saved address: the full-screen map, then the details step over it. Resolves with the
 * saved address, or null when the person backs out. An edit comes back with a NEW id (the server
 * replaces the row), so callers move their selected / default / preferred marks to it.
 */
import { centreFor, hasCoords, placeFromServer } from '@/lib/checkout/address';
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
    if (!hasCoords(address)) return { details: { edit: address } };
    const place = placeFromServer({ formattedAddress: address.formattedAddress || address.line1, city: address.city, pincode: address.pincode });
    return { point: centreFor(address), place, details: { edit: address } };
}
