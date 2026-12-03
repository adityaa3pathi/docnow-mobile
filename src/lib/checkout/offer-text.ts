import { formatRupees } from '@/lib/consult/format';
import type { AvailablePromo } from './types';

/** One line per fact about a lab-test promo code, for the Offers page (P14's `docnow://offers`). */
export function offerLines(promo: AvailablePromo, now = new Date()): { off: string; details: string[] } {
    const off =
        promo.discountType === 'PERCENTAGE'
            ? `${promo.discountValue}% off${promo.maxDiscount ? `, up to ${formatRupees(promo.maxDiscount)}` : ''}`
            : `${formatRupees(promo.discountValue)} off`;
    const details: string[] = [];
    if (promo.minOrderValue > 0) details.push(`On orders of ${formatRupees(promo.minOrderValue)} or more`);
    const ends = promo.expiresAt ? new Date(promo.expiresAt) : null;
    if (ends && !Number.isNaN(ends.getTime())) {
        const day = ends.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
        const today = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
        details.push(day === today ? 'Ends today' : `Valid till ${day}`);
    }
    return { off, details };
}

/** Codes past their end are hidden, in case the list was cached before they ran out. */
export const liveOffers = (promos: AvailablePromo[], now = new Date()) =>
    promos.filter((p) => !p.expiresAt || new Date(p.expiresAt).getTime() > now.getTime());
