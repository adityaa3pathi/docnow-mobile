import { describe, expect, it } from 'vitest';

import { liveOffers, offerLines } from './offer-text';
import type { AvailablePromo } from './types';

const promo = (over: Partial<AvailablePromo>): AvailablePromo => ({
    id: 'p', code: 'C', description: null, discountType: 'FLAT', discountValue: 100, maxDiscount: null, minOrderValue: 0, expiresAt: null, ...over,
});
const NOW = new Date('2026-12-03T06:00:00Z'); // 11:30 IST

describe('offer wording', () => {
    it('says "Ends today" only for today in India, with the year when it is not this year', () => {
        expect(offerLines(promo({ expiresAt: '2026-12-03T18:29:00Z' }), NOW).details).toEqual(['Ends today']);
        expect(offerLines(promo({ expiresAt: '2027-12-03T18:29:00Z' }), NOW).details).toEqual(['Valid till 3 Dec 2027']);
        expect(offerLines(promo({ expiresAt: '2026-12-20T10:00:00Z' }), NOW).details).toEqual(['Valid till 20 Dec']);
        // 23:59 IST on the 3rd is still the 3rd in India though it is the 4th nowhere.
        expect(offerLines(promo({ expiresAt: '2026-12-03T18:29:59Z' }), NOW).details).toEqual(['Ends today']);
    });

    it('treats an unreadable end the same way in both places: shown, with no end', () => {
        const odd = promo({ expiresAt: 'soon' });
        expect(liveOffers([odd], NOW)).toEqual([odd]);
        expect(offerLines(odd, NOW).details).toEqual([]);
        expect(liveOffers([promo({ expiresAt: '2026-12-03T05:59:00Z' })], NOW)).toEqual([]);
    });

    it('describes percentage caps and minimum orders', () => {
        expect(offerLines(promo({ discountType: 'PERCENTAGE', discountValue: 20, maxDiscount: 300, minOrderValue: 999 }), NOW)).toEqual({
            off: '20% off, up to ₹300',
            details: ['On orders of ₹999 or more'],
        });
    });
});
