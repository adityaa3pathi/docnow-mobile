/**
 * Asks the lab partner about one saved address when the person taps it (never the whole list:
 * too slow). Same rule as the map's Confirm: only a "no" stops it being used; an address we
 * couldn't check goes ahead and checkout checks the area again before payment.
 */
import { isPincode, readServiceability } from '@/lib/checkout/address';
import { location as locationApi } from '@/lib/checkout/api';
import type { PinService } from '@/lib/checkout/pin';
import type { SavedAddress } from '@/lib/checkout/types';

import { pointOf } from './distance';

export async function addressService(address: SavedAddress): Promise<PinService> {
    const point = pointOf(address);
    if (!isPincode(address.pincode ?? '')) return 'no-pincode';
    if (!point) return 'error';
    try {
        const reply = await locationApi.serviceability(String(point.latitude), String(point.longitude), address.pincode.trim());
        return readServiceability(reply) === 'yes' ? 'yes' : 'no';
    } catch {
        return 'error';
    }
}

export const usable = (service: PinService) => service !== 'no';
