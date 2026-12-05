/**
 * What the full-screen map's bottom card says about the pinned spot. Pure, so the card's states are
 * tested without a map: loading (shimmer), named with the lab partner's answer, nothing found, offline.
 */
import type { PickedPlace } from './address';

/** How long the pin has to rest before the spot is named, so a drag doesn't fire a lookup per frame. */
export const PIN_LOOKUP_DELAY_MS = 300;

export type PinService = 'yes' | 'no' | 'no-pincode' | 'error';

export type PinLookup =
    | { phase: 'loading' }
    | { phase: 'named'; place: PickedPlace; service: PinService }
    | { phase: 'unnamed' }
    | { phase: 'offline' };

export const PIN_LOADING: PinLookup = { phase: 'loading' };

/**
 * A spot the lab partner turned down can't be confirmed. One we couldn't name or check can: the
 * pincode is then typed on the next step, and checkout checks the area again before payment.
 */
export function canConfirm(lookup: PinLookup): boolean {
    if (lookup.phase === 'unnamed') return true;
    return lookup.phase === 'named' && lookup.service !== 'no';
}

export interface ServiceLine {
    tone: 'ok' | 'bad' | 'muted';
    text: string;
    /** The check itself failed, so the card offers to ask again. */
    retry?: boolean;
}

export function serviceLine(lookup: PinLookup): ServiceLine | null {
    if (lookup.phase === 'offline') return { tone: 'muted', text: 'You are offline. Connect to the internet to check this spot.' };
    if (lookup.phase === 'unnamed') return { tone: 'muted', text: 'We could not name this spot. Move the pin a little, or confirm and add the address next.', retry: true };
    if (lookup.phase !== 'named') return null;
    switch (lookup.service) {
        case 'yes':
            return { tone: 'ok', text: 'Home collection available' };
        case 'no':
            return { tone: 'bad', text: "We don't collect here yet" };
        case 'no-pincode':
            return { tone: 'muted', text: 'We could not find the pincode here. You can add it on the next step.' };
        case 'error':
            return { tone: 'muted', text: 'We could not check this area. We will check again before you pay.', retry: true };
    }
}

const COUNTRY = /,\s*India$/i;
/** "12", "B-4", "EWS/2/9": too thin to be the bold name on its own. */
const THIN = /^[\w/-]{1,4}$/;

/**
 * "Block D, Sector 46, Gurugram, Haryana 122003, India" → title "Block D", detail the rest, the way
 * food apps show a pinned spot. A bare house number is kept together with its street.
 */
export function splitPlace(formattedAddress: string): { title: string; detail: string } {
    const parts = formattedAddress
        .replace(COUNTRY, '')
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
    if (!parts.length) return { title: '', detail: '' };
    const take = parts.length > 2 && THIN.test(parts[0]) ? 2 : 1;
    return { title: parts.slice(0, take).join(', '), detail: parts.slice(take).join(', ') };
}
