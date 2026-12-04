/**
 * One idempotency key per intended order. A retried tap, or a retry after the app was killed
 * mid-payment, reuses it so the server returns the same booking instead of making a second one.
 *
 * "The same order" is the cart, the slot and what is being bought and how: the items (test and
 * patient), the date, the address, the promo, the wallet, who is billed and how it is paid. Change
 * any of those and it is a new order with a new key, as in the consult booking; otherwise the
 * server (which matches on the key alone) would hand back the first booking at its old price.
 */
import type { AsyncStore } from '@/lib/consult/bookingFlow';
import { sanitizeKey } from '@/lib/consult/idempotency';
import { USER_KEY_PREFIXES } from '@/lib/storage-keys';

const PREFIX = USER_KEY_PREFIXES.checkoutAttempt;

/** What the order is. Missing fields mean the same as their defaults in both checkouts. */
export interface OrderContents {
    items: readonly { testCode: string; patientId?: string | null }[];
    slotDate: string;
    addressId: string;
    promoCode?: string | null;
    useWallet?: boolean;
    billingPatientId?: string | null;
    paymentMethod?: string | null;
}

/** FNV-1a, 32 bits, from a given start: enough to tell one phone's orders apart. */
function fnv1a(text: string, seed: number): string {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

/**
 * A short, stable fingerprint of the order. Item order does not matter; a promo code's case, an
 * empty promo, `self` as the billed person and an unset payment method (online) are normalised, so
 * the shop cart and the tests checkout give the same fingerprint for the same order.
 */
export function orderFingerprint(order: OrderContents): string {
    const canonical = JSON.stringify({
        items: order.items.map((i) => `${i.testCode}|${i.patientId ?? ''}`).sort(),
        date: order.slotDate,
        address: order.addressId,
        promo: (order.promoCode ?? '').trim().toUpperCase(),
        wallet: Boolean(order.useWallet),
        billed: order.billingPatientId && order.billingPatientId !== 'self' ? order.billingPatientId : '',
        method: order.paymentMethod || 'ONLINE',
    });
    return `${fnv1a(canonical, 0x811c9dc5)}${fnv1a(canonical, 0x01000193)}`;
}

export function attemptName(cartId: string, slotId: string, fingerprint: string): string {
    return `${PREFIX}${cartId}:${slotId}:${fingerprint}`;
}

/** The id generator is passed in so tested files never load the native crypto module. */
export async function checkoutAttemptKey(
    cartId: string,
    slotId: string,
    order: OrderContents,
    store: AsyncStore | null,
    makeId: () => string,
): Promise<string> {
    const name = attemptName(cartId, slotId, orderFingerprint(order));
    try {
        const existing = await store?.getItem(name);
        if (existing) return existing;
    } catch {
        // Storage failed: a fresh key still makes one booking for this attempt.
    }
    const key = sanitizeKey(makeId());
    try {
        await store?.setItem(name, key);
    } catch {
        // The key still works for this attempt.
    }
    return key;
}

/** A store that can list its keys (AsyncStorage can). */
export type ListingStore = AsyncStore & { getAllKeys?: () => Promise<readonly string[]> };

/**
 * An order was placed: every key for this cart goes, other slots and earlier versions of the order
 * included. A key left behind would, for the same order later, bring back this booking.
 */
export async function forgetCheckoutAttempts(cartId: string, store: ListingStore | null) {
    let names: readonly string[] = [];
    try {
        names = ((await store?.getAllKeys?.()) ?? []).filter((k) => k.startsWith(`${PREFIX}${cartId}:`));
    } catch {
        // Nothing listed, nothing to forget.
    }
    await Promise.all(
        names.map(async (name) => {
            try {
                await store?.removeItem(name);
            } catch {
                // Nothing to forget.
            }
        }),
    );
}

/**
 * The server's answers for a key that can no longer place this order: its booking ended (payment
 * failed, cancelled, expired, refunded), or the key was used for a different order. A fresh key
 * fixes both. IDEMPOTENCY_IN_PROGRESS is not one of them: the first request is still running, and
 * a new key would make a second booking.
 */
const SPENT_KEY_CODES = new Set(['IDEMPOTENCY_KEY_ENDED', 'IDEMPOTENCY_KEY_REUSED']);

export function isSpentKeyError(error: unknown): boolean {
    const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
    const code = response?.data?.code;
    return response?.status === 409 && typeof code === 'string' && SPENT_KEY_CODES.has(code);
}

/**
 * Sends the order with its key. If the server says the key is spent, forgets the cart's keys and
 * sends once more with a fresh one; any other error, or a second refusal, goes to the caller.
 */
export async function sendWithCheckoutKey<T>(
    keyFor: () => Promise<string>,
    forgetKeys: () => Promise<void>,
    send: (key: string) => Promise<T>,
): Promise<T> {
    try {
        return await send(await keyFor());
    } catch (error) {
        if (!isSpentKeyError(error)) throw error;
        await forgetKeys();
        return send(await keyFor());
    }
}
