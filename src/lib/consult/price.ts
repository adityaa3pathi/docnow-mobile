// Ported from docnowtesting/client/src/lib/consult/price.ts (web P5, PR #40; promos from P6, PR #41).
/**
 * The consultation price as the patient sees it before booking: the fee, what a promo code takes
 * off, what the DocNow wallet covers, and what is left to pay by card/UPI. The server works it out again and its numbers win.
 */
export interface ConsultPrice {
    feePaise: number;
    /** Taken off by a promo code. */
    discountPaise: number;
    walletPaise: number;
    /** Left for Razorpay. 0: the promo and wallet cover it all and the booking confirms at once. */
    payPaise: number;
}

/**
 * Wallet balances are rupees (a float). The server reads them as FLOOR(ROUND(balance::numeric, 2) * 100):
 * Postgres turns the float into a 15-digit decimal, then rounds half away from zero. Doing the same on
 * the decimal digits matters: 1.005 * 100 is 100.4999... in floats (100), but the server gets 101, and
 * a mismatch would refuse every wallet booking with "balance just changed".
 */
export function walletRupeesToPaise(balance: number | null | undefined): number {
    if (typeof balance !== 'number' || !Number.isFinite(balance) || balance <= 0) return 0;
    const digits = balance.toPrecision(15);
    if (/e/i.test(digits)) return Math.round(balance * 100);
    const [whole, frac = ''] = digits.split('.');
    const f = (frac + '000').slice(0, 3);
    return Number(whole) * 100 + Number(f.slice(0, 2)) + (Number(f[2]) >= 5 ? 1 : 0);
}

/** Razorpay's smallest payment (₹1). The card is never left a smaller share (same rule as the server). */
const MIN_CARD_PAISE = 100;

/** The promo discount comes off first; the wallet then covers what is left (same order as the server). */
export function consultPrice(feePaise: number, walletBalancePaise: number, useWallet: boolean, discountPaise = 0): ConsultPrice {
    const discount = Math.max(0, Math.min(discountPaise, feePaise));
    const afterDiscount = feePaise - discount;
    let walletPaise = useWallet ? Math.max(0, Math.min(walletBalancePaise, afterDiscount)) : 0;
    const card = afterDiscount - walletPaise;
    if (card > 0 && card < MIN_CARD_PAISE) walletPaise = Math.max(0, afterDiscount - MIN_CARD_PAISE);
    return { feePaise, discountPaise: discount, walletPaise, payPaise: afterDiscount - walletPaise };
}

export interface PriceLine {
    label: string;
    value: string;
}

/** The lines above the total on Review and pay. None when nothing comes off the fee. */
export function priceLines(p: ConsultPrice, format: (paise: number) => string, promoCode?: string | null): PriceLine[] | undefined {
    if (p.discountPaise === 0 && p.walletPaise === 0) return undefined;
    return [
        { label: 'Consultation fee', value: format(p.feePaise) },
        ...(p.discountPaise > 0 ? [{ label: promoCode ? `Promo ${promoCode}` : 'Promo discount', value: `− ${format(p.discountPaise)}` }] : []),
        ...(p.walletPaise > 0 ? [{ label: 'From DocNow wallet', value: `− ${format(p.walletPaise)}` }] : []),
    ];
}

/**
 * What the booking costs in all (card/UPI plus wallet), after any promo. A hold that ended unpaid
 * gave its promo use back, so it shows the full fee. Older servers send only amountPaise.
 */
export function bookingTotalPaise(b: { amountPaise: number; feePaise?: number; discountPaise?: number; status?: string; paymentCaptured?: boolean }): number {
    if (b.feePaise === undefined) return b.amountPaise;
    const endedUnpaid = b.paymentCaptured === false && b.amountPaise > 0 && b.status !== undefined && b.status !== 'PENDING_PAYMENT';
    return endedUnpaid ? b.feePaise : b.feePaise - (b.discountPaise ?? 0);
}

/** The price lines for a booking already made, for BookingSummary. */
export function bookedPriceLines(
    b: { amountPaise: number; feePaise?: number; walletPaise?: number; discountPaise?: number; promoCode?: string | null; status: string; paymentCaptured: boolean },
    format: (paise: number) => string,
) {
    const wallet = b.walletPaise ?? 0;
    const discount = b.discountPaise ?? 0;
    if (wallet === 0 && discount === 0) return { lines: undefined, amountLabel: 'Amount', amount: format(b.amountPaise) };
    const lines = priceLines({ feePaise: b.feePaise ?? b.amountPaise, discountPaise: discount, walletPaise: wallet, payPaise: b.amountPaise }, format, b.promoCode);
    if (b.status === 'PENDING_PAYMENT') return { lines, amountLabel: 'To pay now', amount: format(b.amountPaise) };
    // A hold that ended unpaid: nothing was charged, and the wallet part and the promo use went back, so just the price.
    if (!b.paymentCaptured && b.amountPaise > 0) return { lines: undefined, amountLabel: 'Amount', amount: format(bookingTotalPaise(b)) };
    if (b.amountPaise === 0) {
        if (wallet > 0) return { lines: discount > 0 ? lines : undefined, amountLabel: 'Paid from DocNow wallet', amount: format(wallet) };
        return { lines, amountLabel: 'You paid', amount: format(0) };
    }
    return { lines, amountLabel: 'Paid by card/UPI', amount: format(b.amountPaise) };
}

/** Where a refund goes: "₹100 back to your DocNow wallet and ₹150 to your card/UPI". */
export function refundDestination(refundPaise: number, walletRefundPaise: number | undefined, format: (paise: number) => string): string {
    const wallet = Math.min(walletRefundPaise ?? 0, refundPaise);
    const card = refundPaise - wallet;
    if (wallet > 0 && card > 0) return `${format(wallet)} back to your DocNow wallet and ${format(card)} to your card/UPI`;
    if (wallet > 0) return `${format(wallet)} back to your DocNow wallet`;
    return `${format(card)} to your card/UPI`;
}
