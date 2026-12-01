// Ported from docnowtesting/client/src/lib/consult/settlement.test.ts (doctor-side helpers only).
import { describe, expect, it } from 'vitest';

import {
    bpsToPercentText, contractExplained, contractInWords, hoursText, istMonth, money, moneyA11y, monthName,
    recentMonths, rowLabel, shiftMonth, signedMoney, statementCsv, statementFileName, statusText,
    type ContractTerms, type DoctorMonth, type LedgerKind,
} from './settlement';

const terms = (k: Partial<ContractTerms> & Pick<ContractTerms, 'model'>): ContractTerms => ({
    commissionBps: null, payrollBasis: null, monthlySalaryPaise: null, hourlyRatePaise: null,
    subscriptionFeePaise: null, includedConsults: null, extraConsultPaise: null, ...k,
});

describe('settlement money', () => {
    it('formats paise with ₹, Indian grouping and a clear minus', () => {
        expect(money(3_000_000)).toBe('₹30,000');
        expect(money(1_234_567_89)).toBe('₹12,34,567.89');
        expect(money(-20_000)).toBe('−₹200');
        expect(money(0)).toBe('₹0');
        expect(money(49_950)).toBe('₹499.50');
        expect(money(-1_250)).toBe('−₹12.50');
        expect(signedMoney(40_000)).toBe('+₹400');
        expect(signedMoney(-35_000)).toBe('−₹350');
        expect(moneyA11y(-20_000)).toBe('minus ₹200');
        expect(moneyA11y(20_000)).toBe('₹200');
    });
    it('shows basis points as a percent', () => {
        expect(bpsToPercentText(2000)).toBe('20');
        expect(bpsToPercentText(1250)).toBe('12.5');
        expect(bpsToPercentText(5)).toBe('0.05');
        expect(bpsToPercentText(null)).toBe('');
    });
});

describe('contracts in words', () => {
    it('says each model plainly', () => {
        expect(contractInWords(terms({ model: 'COMMISSION', commissionBps: 2000 }))).toBe('Commission 20%');
        expect(contractInWords(terms({ model: 'PAYROLL', payrollBasis: 'MONTHLY', monthlySalaryPaise: 3_000_000 }))).toBe('Salary ₹30,000/month');
        expect(contractInWords(terms({ model: 'PAYROLL', payrollBasis: 'HOURLY', hourlyRatePaise: 50_000 }))).toBe('₹500/hour online');
        expect(contractInWords(terms({ model: 'SUBSCRIPTION', subscriptionFeePaise: 200_000, includedConsults: 20, extraConsultPaise: 10_000 })))
            .toBe('₹2,000 for 20 consults, ₹100 per extra');
        expect(contractInWords(terms({ model: 'SUBSCRIPTION', subscriptionFeePaise: 200_000, includedConsults: 1, extraConsultPaise: 10_000 })))
            .toBe('₹2,000 for 1 consult, ₹100 per extra');
        expect(contractInWords(null)).toBe('No contract yet');
    });
    it('explains what the terms mean for each consult', () => {
        expect(contractExplained(terms({ model: 'COMMISSION', commissionBps: 1250 }))).toContain("DocNow's 12.5% commission");
        expect(contractExplained(terms({ model: 'PAYROLL', payrollBasis: 'HOURLY', hourlyRatePaise: 1 }))).toContain('time online');
        expect(contractExplained(null)).toContain('not been set yet');
    });
});

describe('row labels', () => {
    const base = { feePaise: null, gatewayPaise: null, penaltyNumber: null, quantity: null, note: null };
    it('explains a consult by model', () => {
        expect(rowLabel({ ...base, kind: 'CONSULT_EARNING', amountPaise: 40_000, feePaise: 50_000 }, 'COMMISSION').detail).toBe('Fee ₹500 less ₹100 commission');
        expect(rowLabel({ ...base, kind: 'CONSULT_EARNING', amountPaise: 48_702, feePaise: 50_000, gatewayPaise: 1_298 }, 'SUBSCRIPTION').detail).toBe('Fee ₹500 less ₹12.98 card charges');
        expect(rowLabel({ ...base, kind: 'CONSULT_EARNING', amountPaise: 0, feePaise: 50_000 }, 'PAYROLL').detail).toBe('Fee ₹500, covered by your pay');
        // A row priced under other terms (a late row, or a month after a change) is explained by its own model.
        expect(rowLabel({ ...base, kind: 'CONSULT_EARNING', amountPaise: 40_000, feePaise: 50_000, model: 'COMMISSION' }, 'SUBSCRIPTION').detail).toBe('Fee ₹500 less ₹100 commission');
    });
    it('numbers penalties and reads month-end rows', () => {
        expect(rowLabel({ ...base, kind: 'NO_SHOW_PENALTY', amountPaise: -20_000, penaltyNumber: 2 })).toEqual({ label: 'No-show penalty', detail: '2nd no-show that month' });
        expect(rowLabel({ ...base, kind: 'NO_SHOW_PENALTY', amountPaise: -35_000, penaltyNumber: 3 }).detail).toBe('3rd no-show that month');
        expect(rowLabel({ ...base, kind: 'NO_SHOW_PENALTY', amountPaise: -35_000, penaltyNumber: 11 }).detail).toBe('11th no-show that month');
        expect(rowLabel({ ...base, kind: 'PAYROLL', amountPaise: 1, quantity: 45_000, note: 'Hours online' })).toEqual({ label: 'Hours online', detail: '12 h 30 min' });
        expect(rowLabel({ ...base, kind: 'PAYROLL', amountPaise: 1, quantity: 11, note: 'Monthly salary (11 of 30 days)' })).toEqual({ label: 'Monthly salary', detail: '11 of 30 days' });
        expect(rowLabel({ ...base, kind: 'PAYROLL', amountPaise: 1, quantity: 30, note: 'Monthly salary' })).toEqual({ label: 'Monthly salary', detail: undefined });
        expect(rowLabel({ ...base, kind: 'ADJUSTMENT', amountPaise: 1, note: 'Waived penalty' })).toEqual({ label: 'Adjustment', detail: 'Waived penalty' });
        expect(rowLabel({ ...base, kind: 'ADJUSTMENT', amountPaise: 1, note: 'Contract corrected' }).label).toBe('Correction to your pay terms');
        expect(hoursText(59)).toBe('0 min');
        expect(hoursText(7200)).toBe('2 h');
    });
    it('still labels a row kind this app version does not know', () => {
        expect(rowLabel({ ...base, kind: 'BONUS' as LedgerKind, amountPaise: 1, note: 'Festival bonus' })).toEqual({ label: 'Other', detail: 'Festival bonus' });
    });
});

describe('months and status', () => {
    it('works in IST calendar months', () => {
        expect(istMonth(new Date('2026-11-30T18:29:00Z'))).toBe('2026-11');
        expect(istMonth(new Date('2026-11-30T18:30:00Z'))).toBe('2026-12');
        expect(shiftMonth('2026-12', 1)).toBe('2027-01');
        expect(shiftMonth('2026-01', -1)).toBe('2025-12');
        expect(recentMonths('2027-01', 3)).toEqual(['2027-01', '2026-12', '2026-11']);
        expect(monthName('2026-11')).toBe('November 2026');
    });
    it('labels each status, and a nothing-due month plainly', () => {
        expect(statusText('OPEN', null).label).toBe('Open (estimate)');
        expect(statusText('CLOSED', null).label).toBe('Closed, awaiting transfer');
        expect(statusText('PAID', { paidAt: '2026-12-01T18:30:00Z', reference: 'UTR1' }).label).toBe('Paid on 2 Dec 2026');
        expect(statusText('PAID', { paidAt: '2026-12-01T18:30:00Z', reference: 'NOTHING_DUE' }).label).toBe('Closed, nothing to pay');
    });
});

describe('statement CSV', () => {
    const month: DoctorMonth = {
        month: '2026-11',
        status: 'OPEN',
        contract: terms({ model: 'SUBSCRIPTION', subscriptionFeePaise: 200_000, includedConsults: 20, extraConsultPaise: 10_000 }),
        totals: { consultCount: 1, earningsPaise: 48_702, penaltiesPaise: -20_000, payrollPaise: 0, subscriptionPaise: -200_000, adjustmentsPaise: 0, carryInPaise: 0, totalPaise: -171_298, payablePaise: 0, carryOutPaise: -171_298 },
        paid: null,
        entries: [
            { id: '1', kind: 'CONSULT_EARNING', eventAt: '2026-11-05T05:00:00Z', amountPaise: 48_702, consultationId: 'c', feePaise: 50_000, gatewayPaise: 1_298, penaltyNumber: null, quantity: null, note: null },
            { id: '2', kind: 'ADJUSTMENT', eventAt: '2026-11-30T19:00:00Z', amountPaise: 1, consultationId: null, feePaise: null, gatewayPaise: null, penaltyNumber: null, quantity: null, note: '=HYPERLINK("x")' },
        ],
        planned: [{ kind: 'SUBSCRIPTION_FEE', amountPaise: -200_000, quantity: 20, note: 'Subscription, 20 consults' }],
        usage: { used: 1, included: 20 },
    };
    it('has the terms, rows in rupees, estimates marked and totals', () => {
        const csv = statementCsv(month, 'Dr "Meera" Rao');
        expect(csv).toContain('"Doctor","Dr ""Meera"" Rao"');
        expect(csv).toContain('"Pay terms","₹2,000 for 20 consults, ₹100 per extra"');
        expect(csv).toContain('"Plan consults","used 1 of 20"');
        expect(csv).toContain('"2026-11-05","Consultation","Fee ₹500 less ₹12.98 card charges",487.02');
        // The adjustment happened after IST midnight: 1 Dec IST.
        expect(csv).toContain('"2026-12-01","Adjustment"');
        expect(csv).toContain('"Month end","Subscription fee (estimate)","Subscription, 20 consults",-2000.00');
        // A closed month's month-end rows are not dated the 1st.
        const closed = statementCsv({ ...month, status: 'CLOSED', planned: [], entries: [{ id: '3', kind: 'PAYROLL', eventAt: '2026-10-31T18:30:00Z', amountPaise: 3_000_000, consultationId: null, feePaise: null, gatewayPaise: null, penaltyNumber: null, quantity: 30, note: 'Monthly salary' }] }, 'Dr X');
        expect(closed).toContain('"Month end","Monthly salary","",30000.00');
        expect(csv).toContain('"Carried to next month",,,-1712.98');
    });
    it('marks an open month\'s totals as estimates and keeps the same total lines as the screen', () => {
        const csv = statementCsv(month, 'Dr X');
        expect(csv).toContain('"Consults",,,1');
        expect(csv).toContain('"Payable (estimate)",,,0.00');
        expect(csv).toContain('"Subscription fee and extras (estimate)",,,-2000.00');
        expect(csv).not.toContain('Salary or hours');
        const payroll = statementCsv({ ...month, contract: terms({ model: 'PAYROLL', payrollBasis: 'MONTHLY', monthlySalaryPaise: 1 }), totals: { ...month.totals, subscriptionPaise: 0 } }, 'Dr X');
        expect(payroll).toContain('"Salary or hours (estimate)",,,0.00');
        expect(payroll).not.toContain('Subscription fee and extras');
    });
    it('leaves planned rows and estimate marks off a closed month', () => {
        const closed = statementCsv({ ...month, status: 'CLOSED' }, 'Dr X');
        expect(closed).not.toContain('estimate');
        expect(closed).toContain('"Payable",,,0.00');
    });
    it('names the bank reference of a paid month, but never the nothing-due marker', () => {
        const paid = statementCsv({ ...month, status: 'PAID', planned: [], paid: { paidAt: '2026-12-01T18:30:00Z', reference: 'UTR9' } }, 'Dr X');
        expect(paid).toContain('"Bank reference","UTR9"');
        const none = statementCsv({ ...month, status: 'PAID', planned: [], paid: { paidAt: '2026-12-01T18:30:00Z', reference: 'NOTHING_DUE' } }, 'Dr X');
        expect(none).not.toContain('NOTHING_DUE');
        expect(none).toContain('"Status","Closed, nothing to pay"');
    });
    it('never lets a cell start a spreadsheet formula', () => {
        const csv = statementCsv(month, '=cmd');
        expect(csv).toContain(`"'=cmd"`);
        expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
        expect(csv).not.toMatch(/(^|,)"=/m);
    });
    it('names the file by month', () => {
        expect(statementFileName('2026-11')).toBe('docnow-earnings-2026-11.csv');
    });
});
