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
    const ends = endOf(promo);
    if (ends) {
        const ist = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-IN', { ...opts, timeZone: 'Asia/Kolkata' });
        const full = { day: 'numeric', month: 'short', year: 'numeric' } as const;
        const sameYear = ist(ends, { year: 'numeric' }) === ist(now, { year: 'numeric' });
        details.push(ist(ends, full) === ist(now, full) ? 'Ends today' : `Valid till ${ist(ends, sameYear ? { day: 'numeric', month: 'short' } : full)}`);
    }
    return { off, details };
}

/** The promo's end, or null when it has none or it can't be read (then it is shown without one). */
function endOf(promo: AvailablePromo): Date | null {
    const ends = promo.expiresAt ? new Date(promo.expiresAt) : null;
    return ends && !Number.isNaN(ends.getTime()) ? ends : null;
}

/** Codes past their end are hidden, in case the list was cached before they ran out. */
export const liveOffers = (promos: AvailablePromo[], now = new Date()) =>
    promos.filter((p) => {
        const ends = endOf(p);
        return !ends || ends.getTime() > now.getTime();
    });
