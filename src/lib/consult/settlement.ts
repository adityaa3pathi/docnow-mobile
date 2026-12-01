/**
 * Doctor settlement (P13), the doctor's side: types and pure helpers for the Earnings screen.
 * Ported from docnowtesting/client/src/lib/consult/settlement.ts (P13 S2). The super admin's
 * payouts, contract form and adjustments stay on the website (the app has no admin), so their
 * types and helpers are left out. The server owns every money rule; this file only formats.
 * Amounts are integer paise; months are IST calendar months (YYYY-MM).
 */
import { istDayKey } from './time';

export type PayModel = 'COMMISSION' | 'PAYROLL' | 'SUBSCRIPTION';
export type PayrollBasis = 'MONTHLY' | 'HOURLY';
export type LedgerKind = 'CONSULT_EARNING' | 'NO_SHOW_PENALTY' | 'PAYROLL' | 'SUBSCRIPTION_FEE' | 'SUBSCRIPTION_EXTRA' | 'ADJUSTMENT';
export type MonthStatus = 'OPEN' | 'CLOSED' | 'PAID';

export interface ContractTerms {
    model: PayModel;
    commissionBps: number | null;
    payrollBasis: PayrollBasis | null;
    monthlySalaryPaise: number | null;
    hourlyRatePaise: number | null;
    subscriptionFeePaise: number | null;
    includedConsults: number | null;
    extraConsultPaise: number | null;
}

export interface Totals {
    consultCount: number;
    earningsPaise: number;
    penaltiesPaise: number;
    payrollPaise: number;
    subscriptionPaise: number;
    adjustmentsPaise: number;
    carryInPaise: number;
    totalPaise: number;
    payablePaise: number;
    carryOutPaise: number;
}

/** One ledger row as the doctor sees it (no DocNow margin). */
export interface LedgerRow {
    id: string;
    kind: LedgerKind;
    eventAt: string;
    amountPaise: number;
    consultationId: string | null;
    feePaise: number | null;
    gatewayPaise: number | null;
    penaltyNumber: number | null;
    quantity: number | null;
    note: string | null;
    /** The pay model of the contract that priced this row (it can differ from the month's). */
    model?: PayModel | null;
}

/** A month-end row worked out now for an open month: an estimate until the month closes. */
export interface PlannedRow {
    kind: LedgerKind;
    amountPaise: number;
    quantity: number | null;
    note: string;
}

export interface SubscriptionUsage {
    used: number;
    included: number;
}

/** `GET /api/doctor/me/earnings?month=YYYY-MM`. */
export interface DoctorMonth {
    month: string;
    status: MonthStatus;
    contract: ContractTerms | null;
    totals: Totals;
    paid: { paidAt: string; reference: string } | null;
    entries: LedgerRow[];
    planned: PlannedRow[];
    usage: SubscriptionUsage | null;
}

/** Reference the server stores when a closed month had nothing to transfer. */
export const NOTHING_DUE = 'NOTHING_DUE';

// ── Money ───────────────────────────────────────────────

const wholeRupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const rupeesAndPaise = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹ with Indian digit grouping, paise as two digits when there are any; a negative amount gets a real minus sign. */
export function money(paise: number): string {
    const abs = Math.abs(paise);
    const text = `₹${(abs % 100 ? rupeesAndPaise : wholeRupees).format(abs / 100)}`;
    return paise < 0 ? `−${text}` : text;
}

/** Same, with a + on positive amounts, for rows that add to or take from the payout. */
export function signedMoney(paise: number): string {
    return paise > 0 ? `+${money(paise)}` : money(paise);
}

/** What a screen reader says for an amount: "minus ₹200" rather than a dash it may skip. */
export function moneyA11y(paise: number): string {
    return paise < 0 ? `minus ${money(-paise)}` : money(paise);
}

export function bpsToPercentText(bps: number | null | undefined): string {
    if (bps == null) return '';
    const whole = Math.floor(bps / 100);
    const rest = bps % 100;
    if (!rest) return String(whole);
    return `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}

// ── Contracts in words ──────────────────────────────────

/** "Commission 20%", "Salary ₹30,000/month", "₹500/hour online", "₹2,000 for 20 consults, ₹100 per extra". */
export function contractInWords(k: ContractTerms | null | undefined): string {
    if (!k) return 'No contract yet';
    if (k.model === 'COMMISSION') return `Commission ${bpsToPercentText(k.commissionBps ?? 0)}%`;
    if (k.model === 'PAYROLL') {
        return k.payrollBasis === 'HOURLY'
            ? `${money(k.hourlyRatePaise ?? 0)}/hour online`
            : `Salary ${money(k.monthlySalaryPaise ?? 0)}/month`;
    }
    const n = k.includedConsults ?? 0;
    return `${money(k.subscriptionFeePaise ?? 0)} for ${n} ${n === 1 ? 'consult' : 'consults'}, ${money(k.extraConsultPaise ?? 0)} per extra`;
}

/** One line on what the contract means for each consult, for the doctor. */
export function contractExplained(k: ContractTerms | null | undefined): string {
    if (!k) return 'Your pay terms have not been set yet. Your consults are kept and counted once they are.';
    if (k.model === 'COMMISSION') return `You get the consult fee less DocNow's ${bpsToPercentText(k.commissionBps ?? 0)}% commission. Promo discounts and card charges are DocNow's.`;
    if (k.model === 'PAYROLL') {
        return k.payrollBasis === 'HOURLY'
            ? 'You are paid for your time online. Consult fees go to DocNow.'
            : 'You are paid a fixed monthly salary. Consult fees go to DocNow.';
    }
    return 'You keep each consult fee less card charges, and pay a monthly plan fee for the included consults. Extra consults are charged per consult; unused ones do not carry over.';
}

// ── Rows ────────────────────────────────────────────────

const ordinal = (n: number) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** "12 h 30 min" from seconds. */
export function hoursText(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m} min`;
    return m ? `${h} h ${m} min` : `${h} h`;
}

type RowLike = Pick<LedgerRow, 'kind' | 'amountPaise' | 'feePaise' | 'gatewayPaise' | 'penaltyNumber' | 'quantity' | 'note'> & { model?: PayModel | null };

/** Rows written when a month closes: they belong to the month, not to a day in it. */
export const isMonthEndRow = (kind: LedgerKind) => kind === 'PAYROLL' || kind === 'SUBSCRIPTION_FEE' || kind === 'SUBSCRIPTION_EXTRA';

/**
 * A plain label and an optional detail line for one row. A consult is explained by the model that
 * priced it (`r.model`), falling back to the month's contract model.
 */
export function rowLabel(r: RowLike, monthModel?: PayModel | null): { label: string; detail?: string } {
    const model = r.model ?? monthModel;
    switch (r.kind) {
        case 'CONSULT_EARNING': {
            if (r.feePaise == null) return { label: 'Consultation' };
            if (model === 'PAYROLL') return { label: 'Consultation', detail: `Fee ${money(r.feePaise)}, covered by your pay` };
            const less = r.feePaise - r.amountPaise;
            if (less <= 0) return { label: 'Consultation', detail: `Fee ${money(r.feePaise)}` };
            const what = model === 'SUBSCRIPTION' ? 'card charges' : model === 'COMMISSION' ? 'commission' : 'deductions';
            return { label: 'Consultation', detail: `Fee ${money(r.feePaise)} less ${money(less)} ${what}` };
        }
        case 'NO_SHOW_PENALTY':
            return { label: 'No-show penalty', detail: r.penaltyNumber ? `${ordinal(r.penaltyNumber)} no-show that month` : undefined };
        case 'PAYROLL':
            // The server writes "Hours online" (quantity = seconds) or "Monthly salary (11 of 30 days)".
            if (r.note?.startsWith('Hours online')) return { label: 'Hours online', detail: r.quantity != null ? hoursText(r.quantity) : undefined };
            return { label: 'Monthly salary', detail: /\((.+)\)/.exec(r.note ?? '')?.[1] };
        case 'SUBSCRIPTION_FEE':
            return { label: 'Subscription fee', detail: r.note ?? undefined };
        case 'SUBSCRIPTION_EXTRA':
            return { label: 'Extra consults', detail: r.note ?? undefined };
        case 'ADJUSTMENT':
            return { label: r.note === 'Contract corrected' ? 'Correction to your pay terms' : 'Adjustment', detail: r.note && r.note !== 'Contract corrected' ? r.note : undefined };
        default:
            // A kind this app version does not know yet: still show the row and its amount.
            return { label: 'Other', detail: r.note ?? undefined };
    }
}

/** A planned (estimate) row has no fee, card part or penalty number. */
export const plannedRowLabel = (r: PlannedRow, monthModel?: PayModel | null) =>
    rowLabel({ ...r, feePaise: null, gatewayPaise: null, penaltyNumber: null }, monthModel);

// ── Status ──────────────────────────────────────────────

export function statusText(status: MonthStatus, paid: { paidAt: string | null; reference: string | null } | null): { label: string; tone: 'info' | 'warning' | 'success' | 'muted' } {
    if (status === 'OPEN') return { label: 'Open (estimate)', tone: 'info' };
    if (status === 'CLOSED') return { label: 'Closed, awaiting transfer', tone: 'warning' };
    if (paid?.reference === NOTHING_DUE) return { label: 'Closed, nothing to pay', tone: 'muted' };
    return { label: paid?.paidAt ? `Paid on ${istDate(paid.paidAt)}` : 'Paid', tone: 'success' };
}

// ── IST months ──────────────────────────────────────────

const IST_MS = 330 * 60_000;

/** YYYY-MM of the IST month holding `d`. */
export function istMonth(d: Date = new Date()): string {
    return new Date(d.getTime() + IST_MS).toISOString().slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
    const [y, m] = month.split('-').map(Number);
    const total = y * 12 + (m - 1) + by;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** The `count` months up to and including `latest`, newest first. */
export function recentMonths(latest: string, count: number): string[] {
    return Array.from({ length: count }, (_, i) => shiftMonth(latest, -i));
}

const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** "November 2026". */
export function monthName(month: string): string {
    return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

export const istDate = (iso: string) => dayFormat.format(new Date(iso));

// ── Statement CSV ───────────────────────────────────────

/** A text cell: quoted, and a leading = + - @ made harmless so a spreadsheet never runs it. */
function textCell(v: string): string {
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
}
/** An amount cell: plain rupees with two decimals, so spreadsheets can add them up. */
const amountCell = (paise: number) => (paise / 100).toFixed(2);

/**
 * The doctor's statement for one month as CSV: what the screen shows, in rupees. On an open month
 * the month-end rows and the totals they feed are marked as estimates, as on the screen.
 */
export function statementCsv(m: DoctorMonth, doctorName: string): string {
    const model = m.contract?.model ?? null;
    const lines: string[] = [];
    const meta = (k: string, v: string) => lines.push(`${textCell(k)},${textCell(v)}`);
    meta('DocNow earnings statement', monthName(m.month));
    meta('Doctor', doctorName);
    meta('Pay terms', contractInWords(m.contract));
    meta('Status', statusText(m.status, m.paid ? { paidAt: m.paid.paidAt, reference: m.paid.reference } : null).label);
    if (m.paid && m.paid.reference !== NOTHING_DUE) meta('Bank reference', m.paid.reference);
    if (m.usage) meta('Plan consults', `used ${m.usage.used} of ${m.usage.included}`);
    lines.push('');
    lines.push(['Date', 'Item', 'Detail', 'Amount (INR)'].map(textCell).join(','));
    for (const r of m.entries) {
        const { label, detail } = rowLabel(r, model);
        const when = isMonthEndRow(r.kind) ? 'Month end' : istDayKey(r.eventAt);
        lines.push([textCell(when), textCell(label), textCell(detail ?? ''), amountCell(r.amountPaise)].join(','));
    }
    const estimate = m.status === 'OPEN';
    // Planned rows are an open month's estimate only; the screen shows them on no other month.
    for (const r of estimate ? m.planned : []) {
        const { label, detail } = plannedRowLabel(r, model);
        lines.push([textCell('Month end'), textCell(`${label} (estimate)`), textCell(detail ?? ''), amountCell(r.amountPaise)].join(','));
    }
    lines.push('');
    const t = m.totals;
    const total = (k: string, paise: number) => lines.push(`${textCell(k)},,,${amountCell(paise)}`);
    const est = (k: string) => (estimate ? `${k} (estimate)` : k);
    lines.push(`${textCell('Consults')},,,${t.consultCount}`);
    total('Consult earnings', t.earningsPaise);
    total('Penalties', t.penaltiesPaise);
    // The same lines as the screen's totals: a contract's own line shows even at zero.
    if (model === 'PAYROLL' || t.payrollPaise) total(est('Salary or hours'), t.payrollPaise);
    if (model === 'SUBSCRIPTION' || t.subscriptionPaise) total(est('Subscription fee and extras'), t.subscriptionPaise);
    total('Adjustments', t.adjustmentsPaise);
    total('Carried in from last month', t.carryInPaise);
    total(est('Payable'), t.payablePaise);
    total('Carried to next month', t.carryOutPaise);
    return `${lines.join('\r\n')}\r\n`;
}

/** File name for a month's statement. */
export const statementFileName = (month: string) => `docnow-earnings-${month}.csv`;
