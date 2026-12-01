import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DoctorEarningsScreen from '@/app/doctor/earnings';
import { doctor as doctorApi } from '@/lib/consult/api';
import { istMonth, shiftMonth, type DoctorMonth } from '@/lib/consult/settlement';
import type { DoctorMe } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';

vi.mock('expo-router', () => ({ router: { push: vi.fn(), back: vi.fn() }, Stack: { Screen: () => null } }));
const share = vi.hoisted(() => ({ shareCsv: vi.fn() }));
vi.mock('@/lib/consult/shareFile', () => share);

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tapLabel(label: string) {
  const el = byLabel(label);
  if (!el) throw new Error(`No element labelled ${label}`);
  await act(async () => el.click());
}
/** React Query hands results over on a timer; give chained reads a few turns. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    await flush();
  }
}
function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

const totals = { consultCount: 2, earningsPaise: 97_404, penaltiesPaise: -20_000, payrollPaise: 0, subscriptionPaise: -200_000, adjustmentsPaise: 0, carryInPaise: 0, totalPaise: -122_596, payablePaise: 0, carryOutPaise: -122_596 };
const month = (over: Partial<DoctorMonth> = {}): DoctorMonth => ({
  month: istMonth(),
  status: 'OPEN',
  contract: { model: 'SUBSCRIPTION', commissionBps: null, payrollBasis: null, monthlySalaryPaise: null, hourlyRatePaise: null, subscriptionFeePaise: 200_000, includedConsults: 20, extraConsultPaise: 10_000 },
  totals,
  paid: null,
  entries: [
    { id: 'e1', kind: 'CONSULT_EARNING', eventAt: '2026-11-05T05:00:00Z', amountPaise: 48_702, consultationId: 'c1', feePaise: 50_000, gatewayPaise: 1_298, penaltyNumber: null, quantity: null, note: null },
    { id: 'e2', kind: 'NO_SHOW_PENALTY', eventAt: '2026-11-06T05:00:00Z', amountPaise: -20_000, consultationId: 'c2', feePaise: null, gatewayPaise: null, penaltyNumber: 2, quantity: null, note: null },
  ],
  planned: [{ kind: 'SUBSCRIPTION_FEE', amountPaise: -200_000, quantity: 20, note: 'Subscription, 20 consults' }],
  usage: { used: 2, included: 20 },
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  share.shareCsv.mockReset();
  vi.spyOn(doctorApi, 'me').mockResolvedValue({ displayName: 'Dr Meera Rao' } as DoctorMe);
});
afterEach(async () => {
  await cleanup();
});

describe('Doctor Earnings screen', () => {
  it('shows the open month as an estimate, the terms in words, penalties numbered and plan use', async () => {
    const earnings = vi.spyOn(doctorApi, 'earnings').mockResolvedValue(month());
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('Open (estimate)'));
    expect(earnings).toHaveBeenCalledWith(istMonth());
    expect(text()).toContain('₹2,000 for 20 consults, ₹100 per extra');
    expect(text()).toContain('2nd no-show that month');
    expect(text()).toContain('used 2 of 20');
    expect(text()).toContain('Subscription fee (estimate)');
    expect(text()).toContain('Payable (estimate)');
    expect(text()).toContain('−₹1,225.96');
    expect(text()).toContain('You owe this');
    // Screen readers hear the sign as a word.
    expect(byLabel('No-show penalties: minus ₹200')).not.toBeNull();
    // Nothing after this month.
    expect(byLabel('Next month')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows a paid month with its date and reference, and a nothing-due month plainly', async () => {
    const prev = shiftMonth(istMonth(), -1);
    const earnings = vi.spyOn(doctorApi, 'earnings').mockImplementation(async (mo: string) => mo === prev
      ? month({ month: prev, status: 'PAID', paid: { paidAt: '2026-12-01T18:30:00Z', reference: 'UTR123' }, planned: [], totals: { ...totals, payablePaise: 50_000, carryOutPaise: 0 } })
      : month());
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('Open (estimate)'));
    await tapLabel('Previous month');
    await settle();
    await waitFor(() => expect(text()).toContain('Paid on 2 Dec 2026'));
    expect(earnings).toHaveBeenLastCalledWith(prev);
    expect(text()).toContain('UTR123');
    expect(text()).not.toContain('(estimate)');
    expect(text()).not.toContain('You owe this');

    await cleanup();
    earnings.mockResolvedValue(month({ status: 'PAID', paid: { paidAt: '2026-12-01T18:30:00Z', reference: 'NOTHING_DUE' }, planned: [] }));
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('Closed, nothing to pay'));
    expect(text()).toContain('There was nothing to transfer for this month.');
    expect(text()).not.toContain('NOTHING_DUE');
  });

  it('never shows the last month under a new month name while it loads', async () => {
    const prev = shiftMonth(istMonth(), -1);
    let release: (m: DoctorMonth) => void = () => undefined;
    vi.spyOn(doctorApi, 'earnings').mockImplementation((mo: string) => mo === prev
      ? new Promise<DoctorMonth>((ok) => { release = ok; })
      : Promise.resolve(month()));
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('Open (estimate)'));
    await tapLabel('Previous month');
    await settle();
    expect(text()).not.toContain('Open (estimate)');
    expect(byLabel('Loading your earnings')).not.toBeNull();
    release(month({ month: prev, status: 'CLOSED', planned: [] }));
    await settle();
    await waitFor(() => expect(text()).toContain('Closed, awaiting transfer'));
  });

  it('says so, with a retry, if the server answers for a different month', async () => {
    vi.spyOn(doctorApi, 'earnings').mockResolvedValue(month({ month: '2001-01' }));
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('We could not load this month.'));
    expect(text()).not.toContain('Open (estimate)');
    expect(byLabel('Try again')).not.toBeNull();
  });

  it('shows a carry to next month whatever its sign', async () => {
    vi.spyOn(doctorApi, 'earnings').mockResolvedValue(month({ status: 'CLOSED', planned: [], totals: { ...totals, carryOutPaise: 50_000 } }));
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(byLabel('Carried to next month: ₹500')).not.toBeNull());
    expect(text()).not.toContain('You owe this');
  });

  it('shows the error with a retry', async () => {
    const earnings = vi.spyOn(doctorApi, 'earnings').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(month());
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(byLabel('Try again')).not.toBeNull());
    await tapLabel('Try again');
    await settle();
    await waitFor(() => expect(text()).toContain('Open (estimate)'));
    expect(earnings).toHaveBeenCalledTimes(2);
  });

  it('shares the month as a CSV statement with the doctor name, and says when sharing fails', async () => {
    vi.spyOn(doctorApi, 'earnings').mockResolvedValue(month());
    share.shareCsv.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Sharing is not available on this phone.'));
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(byLabel('Share statement (CSV)')).not.toBeNull());
    await tapLabel('Share statement (CSV)');
    await flush();
    expect(share.shareCsv).toHaveBeenCalledTimes(1);
    const [csv, name] = share.shareCsv.mock.calls[0] as [string, string];
    expect(csv).toContain('"Doctor","Dr Meera Rao"');
    expect(csv).toContain('No-show penalty');
    expect(name).toBe(`docnow-earnings-${istMonth()}.csv`);

    await tapLabel('Share statement (CSV)');
    await flush();
    await waitFor(() => expect(text()).toContain('Sharing is not available on this phone.'));
  });

  it('says plainly when there are no pay terms and nothing in the month', async () => {
    vi.spyOn(doctorApi, 'earnings').mockResolvedValue(month({
      contract: null, entries: [], planned: [], usage: null,
      totals: { consultCount: 0, earningsPaise: 0, penaltiesPaise: 0, payrollPaise: 0, subscriptionPaise: 0, adjustmentsPaise: 0, carryInPaise: 0, totalPaise: 0, payablePaise: 0, carryOutPaise: 0 },
    }));
    await render(withQuery(<DoctorEarningsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('No contract yet'));
    expect(text()).toContain('Your pay terms have not been set yet.');
    expect(text()).toContain('Nothing in this month yet.');
    expect(text()).not.toContain('Subscription fee and extras');
  });
});
