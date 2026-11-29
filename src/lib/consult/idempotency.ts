// Ported from docnowtesting/client/src/lib/consult/idempotency.ts, async over AsyncStorage.
// One key per booking attempt (slot, person, and how it is paid, e.g. "wallet"). A repeat reuses it;
// changing how it is paid is a new attempt; a dead booking forgets it.
import type { AsyncStore } from './bookingFlow';

const PREFIX = 'consult-attempt:';

/** Every way a booking can be paid that gets its own key: card only (''), and with the wallet. */
export const ATTEMPT_VARIANTS = ['', 'wallet'] as const;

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
