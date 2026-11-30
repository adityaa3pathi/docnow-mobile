import { describe, expect, it } from 'vitest';
import type { AsyncStore } from './bookingFlow';
import { attemptKey, attemptVariant, forgetAllAttemptKeys, forgetAttemptKey, type ListingStore } from './idempotency';

function memory(): AsyncStore {
    const m = new Map<string, string>();
    return {
        getItem: async (k) => m.get(k) ?? null,
        setItem: async (k, v) => void m.set(k, v),
        removeItem: async (k) => void m.delete(k),
    };
}

function listing(): ListingStore & { names: () => string[] } {
    const m = new Map<string, string>();
    return {
        getItem: async (k) => m.get(k) ?? null,
        setItem: async (k, v) => void m.set(k, v),
        removeItem: async (k) => void m.delete(k),
        getAllKeys: async () => [...m.keys()],
        names: () => [...m.keys()],
    };
}

let n = 0;
const makeId = () => `id-${++n}-1234-5678`;

describe('attemptKey', () => {
    it('reuses the key for the same slot and person, and differs for another', async () => {
        const s = memory();
        const a = await attemptKey('slot-1', 'person-1', s, makeId);
        expect(await attemptKey('slot-1', 'person-1', s, makeId)).toBe(a);
        expect(await attemptKey('slot-2', 'person-1', s, makeId)).not.toBe(a);
        expect(await attemptKey('slot-1', 'person-2', s, makeId)).not.toBe(a);
    });
    it('makes a fresh key after the old one is forgotten', async () => {
        const s = memory();
        const a = await attemptKey('slot-1', 'person-1', s, makeId);
        await forgetAttemptKey('slot-1', 'person-1', s);
        expect(await attemptKey('slot-1', 'person-1', s, makeId)).not.toBe(a);
    });
    it('makes keys the server accepts, capped at 64 characters', async () => {
        expect(await attemptKey('s', 'p', memory(), () => 'a-b-c-d-1234')).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
        const long = await attemptKey('s', 'p', memory(), () => 'x'.repeat(200) + '!!');
        expect(long).toHaveLength(64);
    });
    it('returns a fresh key and does not throw when storage fails', async () => {
        const broken: AsyncStore = {
            getItem: async () => { throw new Error('x'); },
            setItem: async () => { throw new Error('x'); },
            removeItem: async () => { throw new Error('x'); },
        };
        expect(await attemptKey('s', 'p', broken, makeId)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
        expect(await attemptKey('s', 'p', null, makeId)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
        await expect(forgetAttemptKey('s', 'p', broken)).resolves.toBeUndefined();
    });
    it('keeps a wallet attempt apart from a card-only one', async () => {
        const s = memory();
        const plain = await attemptKey('slot-1', 'person-1', s, makeId);
        const wallet = await attemptKey('slot-1', 'person-1', s, makeId, 'wallet');
        expect(wallet).not.toBe(plain);
        expect(await attemptKey('slot-1', 'person-1', s, makeId, 'wallet')).toBe(wallet);
        await forgetAttemptKey('slot-1', 'person-1', s, 'wallet');
        expect(await attemptKey('slot-1', 'person-1', s, makeId)).toBe(plain);
        expect(await attemptKey('slot-1', 'person-1', s, makeId, 'wallet')).not.toBe(wallet);
    });
});

describe('promo variants', () => {
    it('name the wallet and the code, like the web', () => {
        expect(attemptVariant(false)).toBe('');
        expect(attemptVariant(true)).toBe('wallet');
        expect(attemptVariant(false, 'DOC20')).toBe('promo-DOC20');
        expect(attemptVariant(true, 'DOC20')).toBe('wallet-promo-DOC20');
    });
    it('a settled booking forgets every key for the slot and person, promo codes included, and no one else\'s', async () => {
        const s = listing();
        const promo = await attemptKey('slot-1', 'p1', s, makeId, 'wallet-promo-DOC20');
        await attemptKey('slot-1', 'p1', s, makeId);
        await attemptKey('slot-1', 'p1', s, makeId, 'promo-NEW50');
        await attemptKey('slot-1', 'p10', s, makeId, 'promo-DOC20');
        await s.setItem('consult-checkout-opened:c1', '1');
        await forgetAllAttemptKeys('slot-1', 'p1', s);
        expect(s.names().sort()).toEqual(['consult-attempt:slot-1:p10:promo-DOC20', 'consult-checkout-opened:c1']);
        expect(await attemptKey('slot-1', 'p1', s, makeId, 'wallet-promo-DOC20')).not.toBe(promo);
    });
    it('without a key listing, the card and wallet keys still go', async () => {
        const s = memory();
        await attemptKey('slot-1', 'p1', s, makeId);
        const w = await attemptKey('slot-1', 'p1', s, makeId, 'wallet');
        await forgetAllAttemptKeys('slot-1', 'p1', s);
        expect(await s.getItem('consult-attempt:slot-1:p1')).toBeNull();
        expect(await attemptKey('slot-1', 'p1', s, makeId, 'wallet')).not.toBe(w);
    });
});
