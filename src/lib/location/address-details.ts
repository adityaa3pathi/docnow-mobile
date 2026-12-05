/**
 * The details step after Confirm on the map: house (required), building/street, landmark, a
 * Home / Work / Other label, city and pincode. Pure, so the form rules are tested apart from the sheet.
 *
 * `composeLine1` matches the server's (DOCNOW server/src/utils/addressDetails.ts): line1 is what
 * older screens, the website and the lab partner show, so it stays filled.
 */
import type { PickedPlace } from '@/lib/checkout/address';
import type { AddressInput, SavedAddress } from '@/lib/checkout/types';

export const ADDRESS_LABELS = ['Home', 'Work', 'Other'] as const;
export type AddressLabel = (typeof ADDRESS_LABELS)[number];

export const LIMITS = { house: 120, street: 200, landmark: 120 } as const;

export interface DetailsForm {
    house: string;
    street: string;
    landmark: string;
    label: AddressLabel | null;
    city: string;
    pincode: string;
}

export type DetailsField = keyof Omit<DetailsForm, 'label'>;

/** "home", " WORK " → the label; anything else → null. */
export function toLabel(raw: unknown): AddressLabel | null {
    if (typeof raw !== 'string') return null;
    const t = raw.trim().toLowerCase();
    return ADDRESS_LABELS.find((l) => l.toLowerCase() === t) ?? null;
}

/**
 * The form for a confirmed spot. Editing keeps the saved house, street, landmark and label; city and
 * pincode come from the spot (falling back to the saved ones when the map found none). A pincode the
 * map found was checked with the lab partner, so it is locked.
 */
export function formFor(place: PickedPlace, saved?: SavedAddress | null): { form: DetailsForm; pincodeLocked: boolean } {
    const pincode = place.pincode || saved?.pincode || '';
    return {
        form: {
            // Rows saved before S3 have only line1, which held the house details.
            house: saved ? (saved.house ?? saved.line1 ?? '') : '',
            street: saved?.street ?? '',
            landmark: saved?.landmark ?? '',
            label: toLabel(saved?.label),
            city: place.city || saved?.city || '',
            pincode,
        },
        pincodeLocked: Boolean(place.pincode),
    };
}

/** The first problem with the form, on the field it belongs to; null when it can be saved. */
export function validateDetails(form: DetailsForm): { field: DetailsField; message: string } | null {
    if (!form.house.trim()) return { field: 'house', message: 'Add your house or flat number' };
    if (form.house.trim().length > LIMITS.house) return { field: 'house', message: 'House or flat is too long' };
    if (form.street.trim().length > LIMITS.street) return { field: 'street', message: 'Building or street is too long' };
    if (form.landmark.trim().length > LIMITS.landmark) return { field: 'landmark', message: 'Landmark is too long' };
    if (!form.city.trim()) return { field: 'city', message: 'Add the city' };
    if (!/^\d{6}$/.test(form.pincode.trim())) return { field: 'pincode', message: 'Enter a 6-digit pincode' };
    return null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The part of Google's address before the city: "Sipri Bazar, Jhansi, Uttar Pradesh 284003, India" → "Sipri Bazar". */
export function areaOf(formattedAddress: string | null | undefined, city?: string | null, pincode?: string | null): string | null {
    if (!formattedAddress) return null;
    const parts = formattedAddress.split(',').map((p) => p.trim()).filter(Boolean);
    const cityAt = city ? parts.findIndex((p) => same(p, city)) : -1;
    const kept = (cityAt > 0 ? parts.slice(0, cityAt) : parts).filter(
        (p) => !same(p, 'India') && !(pincode && p.includes(pincode)) && !(city && same(p, city)),
    );
    return kept.join(', ') || null;
}

/** line1 for older readers: "house, building/street"; without a street, the map's area stands in. */
export function composeLine1(d: { house?: string | null; street?: string | null; formattedAddress?: string | null; city?: string | null; pincode?: string | null }): string {
    const house = d.house?.trim() || null;
    const street = d.street?.trim() || areaOf(d.formattedAddress, d.city, d.pincode);
    const parts = [house, street].filter((p): p is string => !!p);
    // An older row's whole line1 sits in house; don't repeat an area it already names.
    if (parts.length === 2 && parts[0].toLowerCase().includes(parts[1].toLowerCase())) parts.pop();
    return parts.join(', ');
}

/** What POST/PUT /api/profile/addresses take; blanks go as null so an edit can clear them. */
export function toAddressInput(form: DetailsForm, spot: { latitude: number; longitude: number; place: PickedPlace }): AddressInput {
    const formattedAddress = spot.place.formattedAddress.trim() || null;
    const city = form.city.trim();
    const pincode = form.pincode.trim();
    return {
        line1: composeLine1({ house: form.house, street: form.street, formattedAddress, city, pincode }),
        house: form.house.trim(),
        street: form.street.trim() || null,
        landmark: form.landmark.trim() || null,
        label: form.label,
        formattedAddress,
        city,
        pincode,
        lat: String(spot.latitude),
        long: String(spot.longitude),
    };
}

/** A card's title: its label when it has one, else its first line, else its city. */
export function addressTitle(address: Pick<SavedAddress, 'label' | 'line1' | 'city'>): string {
    return toLabel(address.label) ?? (address.line1?.trim() || address.city);
}

/** The line under the title: the address itself when the title is a label, else city and pincode. */
export function addressSubtitle(address: Pick<SavedAddress, 'label' | 'line1' | 'city' | 'pincode'>): string {
    const place = [address.city, address.pincode].filter(Boolean).join(' - ');
    return toLabel(address.label) ? [address.line1?.trim(), place].filter(Boolean).join(', ') : place;
}
