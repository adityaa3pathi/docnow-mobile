// Ported from docnowtesting/client/src/lib/consult/idempotency.ts, async over AsyncStorage.
// One key per booking attempt (slot, person, and how it is paid, e.g. "wallet" or "promo-DOC20"). A repeat reuses it;
// changing how it is paid is a new attempt; a dead booking forgets it.
import type { AsyncStore } from './bookingFlow';
import { USER_KEY_PREFIXES } from '@/lib/storage-keys';

const PREFIX = USER_KEY_PREFIXES.consultAttempt;

/** The fixed ways a booking can be paid that get their own key: card only (''), and with the wallet. */
export const ATTEMPT_VARIANTS = ['', 'wallet'] as const;

/** The key variant for how a booking is paid: '', 'wallet', 'promo-DOC20' or 'wallet-promo-DOC20' (same as the web). */
export function attemptVariant(withWallet: boolean, promoCode?: string | null): string {
    return [withWallet ? 'wallet' : '', promoCode ? `promo-${promoCode}` : ''].filter(Boolean).join('-');
}

const keyName = (slotId: string, patientId: string, variant: string) => `${PREFIX}${slotId}:${patientId}${variant ? `:${variant}` : ''}`;

export function sanitizeKey(id: string): string {
    return `k_${id.replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 64);
}

/** The random id generator is passed in so tests never load the native crypto module. */
export async function attemptKey(slotId: string, patientId: string, store: AsyncStore | null, makeId: () => string, variant = ''): Promise<string> {
    const name = keyName(slotId, patientId, variant);
    try {
        const existing = await store?.getItem(name);
        if (existing) return existing;
    } catch {
        // Storage failed: fall through to a fresh key.
    }
    const key = sanitizeKey(makeId());
    try {
        await store?.setItem(name, key);
    } catch {
        // The key still works for this attempt.
    }
    return key;
}

export async function forgetAttemptKey(slotId: string, patientId: string, store: AsyncStore | null, variant = '') {
    try {
        await store?.removeItem(keyName(slotId, patientId, variant));
    } catch {
        // Nothing to forget.
    }
}

/** A store that can list its keys (AsyncStorage can), so every promo variant can be found. */
export type ListingStore = AsyncStore & { getAllKeys?: () => Promise<readonly string[]> };

/**
 * A settled booking: the saved record doesn't say how it was paid, and a promo variant carries the
 * code, so every key for this slot and person goes. Without a key listing, the fixed variants go.
 */
export async function forgetAllAttemptKeys(slotId: string, patientId: string, store: ListingStore | null) {
    const base = keyName(slotId, patientId, '');
    let names: string[] = ATTEMPT_VARIANTS.map((v) => keyName(slotId, patientId, v));
    try {
        const all = await store?.getAllKeys?.();
        if (all) names = [...new Set([...names, ...all.filter((k) => k.startsWith(`${base}:`))])];
    } catch {
        // Listing failed: the fixed variants still go.
    }
    await Promise.all(names.map(async (name) => {
        try {
            await store?.removeItem(name);
        } catch {
            // Nothing to forget.
        }
    }));
}
