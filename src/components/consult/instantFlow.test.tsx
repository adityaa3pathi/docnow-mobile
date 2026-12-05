import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ConsultNowScreen from '@/app/consult/now';
import { account } from '@/lib/account/api';
import { consult, instant, people, type Person } from '@/lib/consult/api';
import type { CreateBookingResponse, InstantAvailability, InstantView } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Asha', mobile: '9876543210' }, signOut: vi.fn() }) }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({}),
  Link: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    default: {
      getItem: vi.fn(async (k: string) => store.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => void store.set(k, v)),
      removeItem: vi.fn(async (k: string) => void store.delete(k)),
      getAllKeys: vi.fn(async () => [...store.keys()]),
      clear: () => store.clear(),
      keys: () => [...store.keys()],
    },
  };
});
let uuid = 0;
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++uuid}` }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));

const SELF: Person = { id: 'p-self', name: 'Asha', relation: 'Self', age: 34, gender: 'Female', allergies: [], allergiesConfirmedAt: '2026-11-29T10:00:00Z' };
const ONLINE: InstantAvailability = { specialty: { id: 'gp', name: 'General Physician', slug: 'gp' }, online: 2, free: 1, feeMinPaise: 30000, feeMaxPaise: 45000, nextSlot: null };

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null) {
  if (!el) throw new Error('Element not found');
  await act(async () => el.click());
}
async function type(id: string, value: string) {
  const el = $(id) as HTMLTextAreaElement | null;
  if (!el) throw new Error(`No input with testID "${id}"`);
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}
function view(over: Partial<InstantView> = {}): InstantView {
  return {
    id: 'ir1',
    status: 'SEARCHING',
    reason: 'fever since yesterday',
    shareRecord: false,
    patient: { id: 'p-self', name: 'Asha', relation: 'Self' },
    createdAt: new Date(Date.now() - 5_000).toISOString(),
    searchEndsAt: new Date(Date.now() + 600_000).toISOString(),
    serverTime: new Date().toISOString(),
    position: 1,
    asking: true,
    doctorsOnline: 2,
    doctorsFree: 1,
    doctor: null,
    payBy: null,
    slotId: null,
    consultationId: null,
    consultationStatus: null,
    ...over,
  };
}
const ACCEPTED = () => view({
  status: 'ACCEPTED',
  asking: false,
  position: null,
  doctor: { id: 'd1', displayName: 'Dr Rao', photoUrl: null, qualification: 'MBBS', experienceYears: 6, languages: ['Hindi', 'English'], specialty: 'General Physician', feePaise: 35000 },
  payBy: new Date(Date.now() + 170_000).toISOString(),
  slotId: 'slot-now',
});
const attemptKeys = () => (AsyncStorage as unknown as { keys: () => string[] }).keys().filter((k) => k.startsWith('consult-attempt:'));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(router.replace).mockClear();
  vi.mocked(router.push).mockClear();
  (AsyncStorage as unknown as { clear: () => void }).clear();
  vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
  vi.spyOn(people, 'list').mockResolvedValue([SELF]);
  vi.spyOn(account, 'wallet').mockResolvedValue({ balance: 0, transactions: [] } as never);
  vi.spyOn(consult, 'promos').mockResolvedValue([]);
  vi.spyOn(instant, 'availability').mockResolvedValue(ONLINE);
  vi.spyOn(instant, 'active').mockResolvedValue({ request: null });
});
afterEach(async () => {
  vi.useRealTimers();
  await cleanup();
});

describe('Consult a Doc now', () => {
  it('asks with the reason, waits, and stops without a charge', async () => {
    const start = vi.spyOn(instant, 'start').mockResolvedValue(view());
    const stop = vi.spyOn(instant, 'cancel').mockResolvedValue(view({ status: 'CANCELLED' }));
    vi.spyOn(instant, 'poll').mockResolvedValue(view());
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(text()).toContain('2 Docs online now. You pay only after a Doc accepts (fee ₹300 to ₹450).'));

    // Too short: nothing is sent.
    await type('instant-reason', ' a ');
    await tap(byLabel('Find a Doc now'));
    expect(start).not.toHaveBeenCalled();
    expect(text()).toContain('Tell the doctor briefly what is wrong.');

    await type('instant-reason', '  fever \n since   yesterday ');
    await tap(byLabel('Find a Doc now'));
    expect(start).toHaveBeenCalledWith({ patientId: 'p-self', reason: 'fever since yesterday', shareRecord: false });
    await waitFor(() => expect(text()).toContain('Finding a Doc for you'));
    expect(text()).toContain('Asking an available Doc now.');
    expect(text()).toContain('Nothing has been charged.');

    await tap(byLabel('Stop looking'));
    expect(stop).toHaveBeenCalledWith('ir1');
    await waitFor(() => expect(text()).toContain('You stopped looking'));
    expect(text()).toContain('Nothing was charged.');

    // Try again keeps what was typed.
    await tap(byLabel('Try again'));
    expect(($('instant-reason') as HTMLTextAreaElement).value).toContain('fever');
  });

  it('sends the share tick only when ticked, and clears it on a person switch', async () => {
    const MUM: Person = { ...SELF, id: 'p-mum', name: 'Mum', relation: 'Mother', age: 61 };
    vi.mocked(people.list).mockResolvedValue([SELF, MUM]);
    const start = vi.spyOn(instant, 'start').mockResolvedValue(view());
    vi.spyOn(instant, 'poll').mockResolvedValue(view());
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect($('share-record-toggle')).not.toBeNull());
    expect($('share-record-toggle')?.getAttribute('aria-checked')).toBe('false');
    expect(text()).toContain('the doctor who accepts');
    await tap($('share-record-toggle'));
    expect($('share-record-toggle')?.getAttribute('aria-checked')).toBe('true');
    await tap(byLabel('Mum, Mother, 61 years'));
    expect($('share-record-toggle')?.getAttribute('aria-checked')).toBe('false');
    await tap($('share-record-toggle'));
    await type('instant-reason', 'cough for a week');
    await tap(byLabel('Find a Doc now'));
    expect(start).toHaveBeenCalledWith({ patientId: 'p-mum', reason: 'cough for a week', shareRecord: true });
  });

  it('turns Find off and points at a bookable time when nobody is online', async () => {
    vi.mocked(instant.availability).mockResolvedValue({
      ...ONLINE, online: 0, free: 0, feeMinPaise: null, feeMaxPaise: null,
      nextSlot: { slotId: 's9', startsAt: '2099-01-01T05:00:00Z', doctorId: 'd9', doctorName: 'Dr Mehta', feePaise: 40000 },
    });
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(text()).toContain('No Doc is online right now'));
    expect(byLabel('Find a Doc now')?.getAttribute('aria-disabled')).toBe('true');
    await tap(byLabel('Book a time instead with Dr Mehta'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/consult/doctor/[id]', params: { id: 'd9' } });
  });

  it('picks up an accepted request and pays for it with an instant key', async () => {
    vi.mocked(instant.active).mockResolvedValue({ request: ACCEPTED() });
    vi.spyOn(instant, 'poll').mockResolvedValue(ACCEPTED());
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue({
      consultationId: 'c1', status: 'PENDING_PAYMENT', razorpayOrderId: 'o1', amountPaise: 35000, currency: 'INR', keyId: 'k', holdExpiresAt: '2099-01-01T00:00:00Z',
    } as CreateBookingResponse);
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(text()).toContain('A Doc accepted. Pay to start the video call straight away.'));
    expect(text()).toContain('Dr Rao');
    expect(text()).toContain('Speaks Hindi, English');
    expect(text()).toMatch(/Dr Rao is waiting\. Pay within 2:\d\d\./);

    await tap(byLabel('Pay ₹350 and join'));
    expect(create.mock.calls[0][0]).toMatchObject({ slotId: 'slot-now', patientId: 'p-self', instantRequestId: 'ir1', shareRecord: false });
    expect(create.mock.calls[0][0]).not.toHaveProperty('useWallet');
    expect(attemptKeys()).toEqual(['consult-attempt:slot-now:p-self:instant']);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', pay: '1' } });
  });

  it('a pay try with an unknown outcome keeps its key and locks the wallet and code', async () => {
    vi.mocked(account.wallet).mockResolvedValue({ balance: 100, transactions: [] } as never);
    vi.mocked(instant.active).mockResolvedValue({ request: ACCEPTED() });
    vi.spyOn(instant, 'poll').mockResolvedValue(ACCEPTED());
    vi.spyOn(consult, 'createBooking').mockRejectedValue(Object.assign(new Error('timeout'), { isAxiosError: true, code: 'ECONNABORTED' }));
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    await tap(byLabel('Pay ₹350 and join'));
    await waitFor(() => expect(text()).toContain('Your last try may still be going through'));
    expect(attemptKeys()).toEqual(['consult-attempt:slot-now:p-self:instant']);
    expect($('wallet-toggle')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('opens a request already booked before this visit without saying it was just booked', async () => {
    vi.mocked(instant.active).mockResolvedValue({ request: view({ status: 'BOOKED', consultationId: 'c9' }) });
    vi.spyOn(instant, 'poll').mockResolvedValue(view({ status: 'BOOKED', consultationId: 'c9' }));
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c9' } }));
    expect(router.replace).not.toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c9', booked: '1' } });
  });

  it('moves to the booking once the poll says it was paid', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.mocked(instant.active).mockResolvedValue({ request: view() });
    const poll = vi.spyOn(instant, 'poll').mockResolvedValue(view());
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(text()).toContain('Finding a Doc for you'));
    poll.mockResolvedValue(view({ status: 'BOOKED', consultationId: 'c7' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2600);
    });
    await flush();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c7', booked: '1' } });
  });

  it('shows the emergency line from three minutes into a search, and on no match', async () => {
    vi.mocked(instant.active).mockResolvedValue({ request: view({ createdAt: new Date(Date.now() - 181_000).toISOString() }) });
    vi.spyOn(instant, 'poll').mockResolvedValue(view({ status: 'NO_MATCH' }));
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(text()).toContain('No Doc is free right now'));
    expect(text()).toContain('We tried for 10 minutes. Nothing was charged.');
    expect(text()).toContain('Call 112');
  });

  it('turns Find on when a Doc comes online while the form is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const avail = vi.mocked(instant.availability).mockResolvedValue({ ...ONLINE, online: 0, free: 0, feeMinPaise: null, feeMaxPaise: null });
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(byLabel('Find a Doc now')?.getAttribute('aria-disabled')).toBe('true'));
    avail.mockResolvedValue(ONLINE);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await flush();
    expect(byLabel('Find a Doc now')?.getAttribute('aria-disabled')).not.toBe('true');
    expect(text()).toContain('2 Docs online now');
  });

  it('already looking elsewhere: shows that request instead of the form', async () => {
    vi.spyOn(instant, 'start').mockRejectedValue(Object.assign(new Error('x'), { isAxiosError: true, response: { status: 409, data: { error: 'You are already looking for a Doc.' } } }));
    vi.spyOn(instant, 'poll').mockResolvedValue(view());
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect($('instant-reason')).not.toBeNull());
    vi.mocked(instant.active).mockResolvedValue({ request: view() });
    await type('instant-reason', 'fever since yesterday');
    await tap(byLabel('Find a Doc now'));
    await waitFor(() => expect(text()).toContain('Finding a Doc for you'));
  });

  it('too late for Not now: reads it again and opens the booking', async () => {
    vi.mocked(instant.active).mockResolvedValue({ request: ACCEPTED() });
    const poll = vi.spyOn(instant, 'poll').mockResolvedValue(ACCEPTED());
    vi.spyOn(instant, 'cancel').mockRejectedValue(Object.assign(new Error('x'), { isAxiosError: true, response: { status: 409, data: { error: 'This consultation is already paid.' } } }));
    await render(withQuery(<ConsultNowScreen />));
    await waitFor(() => expect(byLabel('Not now')).not.toBeNull());
    poll.mockResolvedValue({ ...ACCEPTED(), status: 'BOOKED', consultationId: 'c5' });
    await tap(byLabel('Not now'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c5', booked: '1' } }));
  });
});
