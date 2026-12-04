import { describe, expect, it } from 'vitest';

import { attemptName, checkoutAttemptKey, forgetCheckoutAttempts, orderFingerprint, type ListingStore, type OrderContents } from './attempt';

function store(initial: Record<string, string> = {}): ListingStore & { map: Record<string, string> } {
    const map = { ...initial };
    return {
        map,
        getItem: async (key) => map[key] ?? null,
        setItem: async (key, value) => {
            map[key] = value;
        },
        removeItem: async (key) => {
            delete map[key];
        },
        getAllKeys: async () => Object.keys(map),
    };
}

const broken: ListingStore = {
    getItem: async () => {
        throw new Error('storage gone');
    },
    setItem: async () => {
        throw new Error('storage gone');
    },
    removeItem: async () => {
        throw new Error('storage gone');
    },
    getAllKeys: async () => {
        throw new Error('storage gone');
    },
};

const ORDER: OrderContents = {
    items: [
        { testCode: 'CBC', patientId: 'p1' },
        { testCode: 'LFT', patientId: null },
    ],
    slotDate: '2026-12-05',
    addressId: 'addr-1',
};

describe('checkoutAttemptKey', () => {
    it('keeps one key per order, so a retry does not book twice', async () => {
        const kept = store();
        let made = 0;
        const make = () => `id-${++made}`;
        const first = await checkoutAttemptKey('cart_1', 'stm_9', ORDER, kept, make);
        const second = await checkoutAttemptKey('cart_1', 'stm_9', { ...ORDER, items: [...ORDER.items].reverse() }, kept, make);
        expect(second).toBe(first);
        expect(made).toBe(1);
    });

    it('gives another slot its own key', async () => {
        const kept = store();
        const a = await checkoutAttemptKey('cart_1', 'stm_9', ORDER, kept, () => 'one');
        const b = await checkoutAttemptKey('cart_1', 'stm_10', ORDER, kept, () => 'two');
        expect(a).not.toBe(b);
    });

    it.each<[string, Partial<OrderContents>]>([
        ['an added test', { items: [...ORDER.items, { testCode: 'KFT', patientId: 'p1' }] }],
        ['a removed test', { items: ORDER.items.slice(0, 1) }],
        ['a test moved to another person', { items: [{ testCode: 'CBC', patientId: 'p2' }, ORDER.items[1]] }],
        ['another date', { slotDate: '2026-12-06' }],
        ['another address', { addressId: 'addr-2' }],
        ['a promo', { promoCode: 'DOC20' }],
        ['the wallet', { useWallet: true }],
        ['another person billed', { billingPatientId: 'p2' }],
        ['pay on collection', { paymentMethod: 'PAY_ON_COLLECTION' }],
    ])('gives a changed order its own key: %s', async (_name, change) => {
        const kept = store();
        const a = await checkoutAttemptKey('cart_1', 'stm_9', ORDER, kept, () => 'one');
        const b = await checkoutAttemptKey('cart_1', 'stm_9', { ...ORDER, ...change }, kept, () => 'two');
        expect(b).not.toBe(a);
        // Changing it back is the first order again.
        expect(await checkoutAttemptKey('cart_1', 'stm_9', ORDER, kept, () => 'three')).toBe(a);
    });

    it('strips anything a header should not carry', async () => {
        const key = await checkoutAttemptKey('cart_1', 'stm_9', ORDER, store(), () => 'a b/c:d\n');
        expect(key).toBe('k_abcd');
    });

    it('still returns a usable key when storage fails', async () => {
        expect(await checkoutAttemptKey('cart_1', 'stm_9', ORDER, broken, () => 'abc')).toBe('k_abc');
    });

    it('works with no storage at all', async () => {
        expect(await checkoutAttemptKey('cart_1', 'stm_9', ORDER, null, () => 'abc')).toBe('k_abc');
    });
});

describe('orderFingerprint', () => {
    it('treats the defaults of both checkouts as the same order', () => {
        const tests = orderFingerprint(ORDER);
        const shop = orderFingerprint({ ...ORDER, promoCode: undefined, useWallet: false, billingPatientId: 'self', paymentMethod: 'ONLINE' });
        expect(shop).toBe(tests);
        expect(orderFingerprint({ ...ORDER, promoCode: 'doc20 ' })).toBe(orderFingerprint({ ...ORDER, promoCode: 'DOC20' }));
    });

    it('is short and safe in a storage key', () => {
        expect(orderFingerprint(ORDER)).toMatch(/^[0-9a-f]{16}$/);
        expect(attemptName('cart_1', 'stm_9', orderFingerprint(ORDER))).toMatch(/^checkout-attempt:cart_1:stm_9:[0-9a-f]{16}$/);
    });
});

describe('forgetCheckoutAttempts', () => {
    it("drops every key for the cart once an order is placed, and keeps other carts' keys", async () => {
        const kept = store({ 'consult-attempt:x': 'k_keep', 'checkout-attempt:cart_2:stm_1:abc': 'k_other' });
        await checkoutAttemptKey('cart_1', 'stm_9', ORDER, kept, () => 'one');
        await checkoutAttemptKey('cart_1', 'stm_9', { ...ORDER, promoCode: 'DOC20' }, kept, () => 'two');
        await checkoutAttemptKey('cart_1', 'stm_10', ORDER, kept, () => 'three');
        await forgetCheckoutAttempts('cart_1', kept);
        expect(Object.keys(kept.map).sort()).toEqual(['checkout-attempt:cart_2:stm_1:abc', 'consult-attempt:x']);
        // The same order later is a new booking, not the one just placed.
        expect(await checkoutAttemptKey('cart_1', 'stm_9', ORDER, kept, () => 'four')).toBe('k_four');
    });

    it('does not throw when storage fails', async () => {
        await expect(forgetCheckoutAttempts('cart_1', broken)).resolves.toBeUndefined();
    });
});
