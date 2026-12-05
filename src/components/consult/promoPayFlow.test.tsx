import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BookScreen from '@/app/consult/book';
import { account } from '@/lib/account/api';
import { consult, people, type Person } from '@/lib/consult/api';
import { forgetKeys, keyFor } from '@/lib/consult/store';
import type { BookingView, CreateBookingResponse } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { BookingCard } from './booking-card';
import { CancelSheet } from './cancel-sheet';

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Asha', mobile: '9876543210' }, signOut: vi.fn() }) }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({ doctorId: 'd1', slotId: 's1' }),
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
const slot = { id: 's1', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z' };
const DOC20 = { code: 'DOC20', description: '₹100 off your first visit', discountPaise: 10000 };
const FREE = { code: 'FREEDOC', description: null, discountPaise: 50000 };

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null) {
  if (!el) throw new Error('Element not found');
  await act(async () => el.click());
}
async function type(id: string, value: string) {
  const el = document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`No input "${id}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}
const wallet = (balance: number) => vi.spyOn(account, 'wallet').mockResolvedValue({ balance, transactions: [] } as never);
const created = (over: Partial<CreateBookingResponse> = {}): CreateBookingResponse => ({
  consultationId: 'c1',
  status: 'PENDING_PAYMENT',
  razorpayOrderId: 'order_1',
  amountPaise: 40000,
  feePaise: 50000,
  walletPaise: 0,
  discountPaise: 10000,
  promoCode: 'DOC20',
  currency: 'INR',
  keyId: 'rzp_test',
  holdExpiresAt: '2099-01-01T04:10:00Z',
  ...over,
} as CreateBookingResponse);
const attemptKeys = () => (AsyncStorage as unknown as { keys: () => string[] }).keys().filter((k) => k.startsWith('consult-attempt:'));
const refused = (status: number, error: string) => ({ isAxiosError: true, response: { status, data: { error } } });

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(router.replace).mockClear();
  (AsyncStorage as unknown as { clear: () => void }).clear();
});
afterEach(async () => cleanup());

async function openReview() {
  await render(withQuery(<BookScreen />));
  await waitFor(() => expect($('promo-box')).not.toBeNull());
  await flush();
}

describe('Review and pay with a promo code', () => {
  beforeEach(() => {
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(people, 'list').mockResolvedValue([SELF]);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([slot] as never);
    vi.spyOn(consult, 'promos').mockResolvedValue([DOC20]);
    wallet(0);
  });

  it('offers the codes for this doctor; one tap prices it, and the booking sends the code and the amount shown', async () => {
    const check = vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue(created());
    await openReview();
    expect(consult.promos).toHaveBeenCalledWith('d1');
    expect(byLabel('Pay ₹500')).not.toBeNull();

    await tap(byLabel('Use DOC20, ₹100 off'));
    expect(check).toHaveBeenCalledWith('DOC20', 's1');
    expect(text()).toContain('DOC20 applied: ₹100 off');
    expect(text()).toContain('₹100 off your first visit');
    expect(byLabel('Promo DOC20: − ₹100')).not.toBeNull();
    expect(byLabel('To pay now: ₹400')).not.toBeNull();

    await tap(byLabel('Pay ₹400'));
    expect(create.mock.calls[0][0]).toMatchObject({ slotId: 's1', patientId: 'p-self', promoCode: 'DOC20', expectedDiscountPaise: 10000 });
    expect(create.mock.calls[0][0]).not.toHaveProperty('useWallet');
    expect(attemptKeys()).toEqual(['consult-attempt:s1:p-self:promo-DOC20']);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', pay: '1' } });
  });

  it('a typed code is sent in capitals; a refusal says why and nothing comes off', async () => {
    const check = vi.spyOn(consult, 'checkPromo').mockRejectedValue(refused(400, 'This promo code does not apply to this doctor'));
    await openReview();
    await type('promo-input', ' summer10 ');
    await tap(byLabel('Apply the promo code'));
    expect(check).toHaveBeenCalledWith('SUMMER10', 's1');
    expect(text()).toContain('This promo code does not apply to this doctor');
    expect(byLabel('Pay ₹500')).not.toBeNull();
  });

  it('Remove puts the full fee back', async () => {
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap(byLabel('Remove the promo code DOC20'));
    expect(byLabel('Pay ₹500')).not.toBeNull();
    expect(text()).not.toContain('Promo DOC20');
  });

  it('a code that covers the whole fee books at once with nothing to pay, and hides the wallet tick', async () => {
    wallet(200);
    vi.mocked(consult.promos).mockResolvedValue([FREE]);
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(FREE);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue(
      created({ status: 'CONFIRMED', razorpayOrderId: null, amountPaise: 0, discountPaise: 50000, promoCode: 'FREEDOC' }),
    );
    await openReview();
    expect($('wallet-toggle')).not.toBeNull();
    await tap(byLabel('Use FREEDOC, ₹500 off'));
    expect($('wallet-toggle')).toBeNull();
    expect(text()).toContain('Covered by your promo code. Confirmed at once.');

    await tap(byLabel('Book · nothing to pay'));
    expect(create.mock.calls[0][0]).toMatchObject({ promoCode: 'FREEDOC', expectedDiscountPaise: 50000 });
    expect(create.mock.calls[0][0]).not.toHaveProperty('useWallet');
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', booked: '1' } });
  });

  it('promo and wallet combine: the discount first, then the wallet, each on its own key', async () => {
    wallet(150);
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue(created({ amountPaise: 25000, walletPaise: 15000 }));
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap($('wallet-toggle'));
    expect(byLabel('Promo DOC20: − ₹100')).not.toBeNull();
    expect(byLabel('From DocNow wallet: − ₹150')).not.toBeNull();
    await tap(byLabel('Pay ₹250'));
    expect(create.mock.calls[0][0]).toMatchObject({ useWallet: true, expectedWalletPaise: 15000, promoCode: 'DOC20', expectedDiscountPaise: 10000 });
    expect(attemptKeys()).toEqual(['consult-attempt:s1:p-self:wallet-promo-DOC20']);
  });

  it('a wallet covering what the promo leaves says it covers the rest', async () => {
    wallet(600);
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap($('wallet-toggle'));
    expect(text()).toContain('Your wallet covers the rest.');
    expect(byLabel('Book · ₹400 from wallet')).not.toBeNull();
  });

  it('a discount that changed is priced again and explained, and the next try gets a fresh key', async () => {
    const check = vi.spyOn(consult, 'checkPromo').mockResolvedValueOnce(DOC20).mockResolvedValueOnce({ ...DOC20, discountPaise: 5000 });
    const create = vi.spyOn(consult, 'createBooking').mockRejectedValueOnce(refused(409, 'Your promo code discount just changed. Please check the amount and try again'));
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap(byLabel('Pay ₹400'));
    expect(check).toHaveBeenCalledTimes(2);
    expect(text()).toContain('The discount for DOC20 just changed. Check the new amount below and try again.');
    expect(attemptKeys()).toEqual([]);
    expect(router.replace).not.toHaveBeenCalled();

    create.mockResolvedValue(created({ amountPaise: 45000, discountPaise: 5000 }));
    await tap(byLabel('Pay ₹450'));
    expect(create.mock.calls[1][0]).toMatchObject({ promoCode: 'DOC20', expectedDiscountPaise: 5000 });
    expect(create.mock.calls[1][0].idempotencyKey).not.toBe(create.mock.calls[0][0].idempotencyKey);
  });

  it('a code used up since it was applied is taken off, with the reason, and the choice is not locked', async () => {
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    vi.spyOn(consult, 'createBooking').mockRejectedValueOnce(refused(400, 'This promo code has been fully used'));
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap(byLabel('Pay ₹400'));
    expect(text()).toContain('This promo code has been fully used. The code was removed; check the new amount.');
    expect(byLabel('Pay ₹500')).not.toBeNull();
    expect(attemptKeys()).toEqual([]);
    expect(text()).not.toContain('Your last try may still be going through');
  });

  it('after a try with an unknown outcome, the code stays put so the retry replays the same key', async () => {
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    const create = vi.spyOn(consult, 'createBooking').mockRejectedValueOnce({ isAxiosError: true });
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap(byLabel('Pay ₹400'));
    expect(text()).toContain('Your last try may still be going through, so try again with the same choice.');
    expect(byLabel('Remove the promo code DOC20')?.getAttribute('aria-disabled')).toBe('true');
    await tap(byLabel('Remove the promo code DOC20'));
    expect(text()).toContain('DOC20 applied');

    create.mockResolvedValue(created());
    await tap(byLabel('Pay ₹400'));
    expect(create.mock.calls[1][0].idempotencyKey).toBe(create.mock.calls[0][0].idempotencyKey);
  });

  it('Pay waits while a code is being checked, and a check that answers after Pay changes nothing', async () => {
    let answer: (q: typeof DOC20) => void = () => {};
    vi.spyOn(consult, 'checkPromo').mockReturnValue(new Promise((r) => { answer = r; }));
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    expect(byLabel('Pay ₹500')?.getAttribute('aria-disabled')).toBe('true');
    await act(async () => answer(DOC20));
    expect(byLabel('Pay ₹400')?.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('the lock after an unknown outcome holds for every person, since the code is shared', async () => {
    const OTHER: Person = { ...SELF, id: 'p-mum', name: 'Mum', relation: 'Mother', age: 60, phone: '9876500000', preferredLanguage: 'hi' };
    vi.mocked(people.list).mockResolvedValue([SELF, OTHER]);
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    vi.spyOn(consult, 'createBooking').mockRejectedValueOnce({ isAxiosError: true });
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap(byLabel('Pay ₹400'));
    await tap(document.querySelector<HTMLElement>('[aria-label*="Mum"]'));
    expect(byLabel('Remove the promo code DOC20')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('a discount change whose re-check fails says why the code was removed, and the offers are read again', async () => {
    vi.spyOn(consult, 'checkPromo').mockResolvedValueOnce(DOC20).mockRejectedValueOnce(refused(400, 'This promo code has expired'));
    vi.spyOn(consult, 'createBooking').mockRejectedValueOnce(refused(409, 'Your promo code discount just changed. Please check the amount and try again'));
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    vi.mocked(consult.promos).mockResolvedValue([]);
    await tap(byLabel('Pay ₹400'));
    await flush();
    expect(text()).toContain('This promo code has expired. The code was removed; check the new amount.');
    expect(text()).not.toContain('just changed');
    expect(byLabel('Use DOC20, ₹100 off')).toBeNull();
    expect(byLabel('Pay ₹500')).not.toBeNull();
  });

  it('a booking the server made without the discount never opens checkout for the full fee', async () => {
    vi.spyOn(consult, 'checkPromo').mockResolvedValue(DOC20);
    vi.spyOn(consult, 'createBooking').mockResolvedValue(created({ amountPaise: 50000, discountPaise: undefined, promoCode: undefined }));
    await openReview();
    await tap(byLabel('Use DOC20, ₹100 off'));
    await tap(byLabel('Pay ₹400'));
    expect(router.replace).not.toHaveBeenCalled();
    expect(text()).toContain('The DOC20 discount was not applied to this booking, so we did not open payment.');
    expect(byLabel('Go to My consultations')).not.toBeNull();
  });

  it('offers that cannot be read leave the box to typing', async () => {
    vi.mocked(consult.promos).mockRejectedValue(new Error('down'));
    await openReview();
    expect(byLabel('Promo code')).not.toBeNull();
    expect(byLabel('Use DOC20, ₹100 off')).toBeNull();
  });
});

function booking(over: Partial<BookingView> = {}): BookingView {
  return {
    consultationId: 'c1', status: 'CONFIRMED', razorpayOrderId: null, amountPaise: 40000, feePaise: 50000, walletPaise: 0, discountPaise: 10000, promoCode: 'DOC20',
    currency: 'INR', keyId: null, holdExpiresAt: '2099-01-01T04:10:00Z', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z',
    doctorId: 'd1', doctorName: 'Dr Rao', specialty: 'GP', patientId: 'p-self', patientName: 'Asha',
    paymentCaptured: true, underStaffCheck: false, refundPaise: 0, refundStatus: null, type: 'VIDEO', hasPrescription: false, ...over,
  } as BookingView;
}

describe('settled promo bookings', () => {
  it('forget every key for the slot, the promo ones too', async () => {
    await keyFor('s1', 'p-self');
    await keyFor('s1', 'p-self', 'wallet-promo-DOC20');
    const other = await keyFor('s1', 'p-other', 'promo-DOC20');
    await forgetKeys('s1', 'p-self');
    expect(attemptKeys()).toEqual(['consult-attempt:s1:p-other:promo-DOC20']);
    expect(await keyFor('s1', 'p-other', 'promo-DOC20')).toBe(other);
  });

  it('the booking card shows what it cost after the promo', async () => {
    await render(<BookingCard booking={booking()} />);
    expect(text()).toContain('For Asha · ₹400');
  });

  it('cancelling a booking the promo paid for says there is nothing to refund', async () => {
    vi.spyOn(consult, 'cancelPreview').mockResolvedValue({ percent: 100, refundPaise: 0, paidPaise: 0 } as never);
    vi.spyOn(consult, 'cancel').mockResolvedValue({ status: 'CANCELLED', refundPaise: 0, refundStatus: null });
    await render(<CancelSheet visible bookingId="c1" unpaid={false} freeByPromo onClose={vi.fn()} onCancelled={vi.fn()} />);
    await waitFor(() => expect(text()).toContain('Nothing was paid for this booking (your promo code covered it), so there is nothing to refund.'));
    expect(text()).not.toContain('will be refunded');
    await tap(byLabel('Cancel booking'));
    await waitFor(() => expect(text()).toContain('Booking cancelled'));
    expect(text()).toContain('Nothing was paid for this booking, so there is nothing to refund.');
  });

  it('a booking with nothing confirmed yet and no promo never claims a promo covered it', async () => {
    vi.spyOn(consult, 'cancelPreview').mockResolvedValue({ percent: 100, refundPaise: 0, paidPaise: 0 } as never);
    await render(<CancelSheet visible bookingId="c1" unpaid={false} onClose={vi.fn()} onCancelled={vi.fn()} />);
    await waitFor(() => expect(text()).toContain('About ₹0 will be refunded'));
    expect(text()).not.toContain('promo code');
  });
});
