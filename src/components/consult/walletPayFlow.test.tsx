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

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null) {
  if (!el) throw new Error('Element not found');
  await act(async () => el.click());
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
  amountPaise: 50000,
  currency: 'INR',
  keyId: 'rzp_test',
  holdExpiresAt: '2099-01-01T04:10:00Z',
  ...over,
} as CreateBookingResponse);
const attemptKeys = () => (AsyncStorage as unknown as { keys: () => string[] }).keys().filter((k) => k.startsWith('consult-attempt:'));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(router.replace).mockClear();
  (AsyncStorage as unknown as { clear: () => void }).clear();
});
afterEach(async () => cleanup());

describe('Review and pay with the DocNow wallet', () => {
  beforeEach(() => {
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(people, 'list').mockResolvedValue([SELF]);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([slot] as never);
    vi.spyOn(consult, 'promos').mockResolvedValue([]);
  });

  it('shows no wallet line when it is empty, and pays the whole fee by card', async () => {
    wallet(0);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue(created());
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(text()).toContain('Review and pay'));
    await flush();
    expect($('wallet-toggle')).toBeNull();

    await tap(byLabel('Pay ₹500'));
    expect(create.mock.calls[0][0]).not.toHaveProperty('useWallet');
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', pay: '1' } });
  });

  it('a part-wallet booking shows the split, sends the amount shown, and still opens checkout', async () => {
    wallet(200);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue(created({ amountPaise: 30000, feePaise: 50000, walletPaise: 20000 }));
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    expect($('wallet-toggle')?.getAttribute('aria-checked')).toBe('false');
    expect(text()).toContain('Balance ₹200. Pay part or all of the fee from it.');

    await tap($('wallet-toggle'));
    expect($('wallet-toggle')?.getAttribute('aria-checked')).toBe('true');
    expect(byLabel('From DocNow wallet: − ₹200')).not.toBeNull();
    expect(byLabel('To pay now: ₹300')).not.toBeNull();
    expect(text()).toContain('₹200 from your wallet, the rest by card or UPI.');

    await tap(byLabel('Pay ₹300'));
    expect(create.mock.calls[0][0]).toMatchObject({ slotId: 's1', patientId: 'p-self', useWallet: true, expectedWalletPaise: 20000 });
    expect(attemptKeys()).toEqual(['consult-attempt:s1:p-self:wallet']);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', pay: '1' } });
  });

  it('a wallet that covers the fee books at once, with no checkout', async () => {
    wallet(750.5);
    vi.spyOn(consult, 'createBooking').mockResolvedValue(created({ status: 'CONFIRMED', razorpayOrderId: null, amountPaise: 0, feePaise: 50000, walletPaise: 50000 }));
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    await tap($('wallet-toggle'));
    expect(text()).toContain('Your wallet covers the whole fee.');
    expect(text()).toContain('Paid from your DocNow wallet. Confirmed at once.');

    await tap(byLabel('Book · ₹500 from wallet'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', booked: '1' } });
  });

  it('never leaves the card under ₹1', async () => {
    wallet(499.5);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    await tap($('wallet-toggle'));
    expect(byLabel('Pay ₹1')).not.toBeNull();
    expect(byLabel('From DocNow wallet: − ₹499')).not.toBeNull();
  });

  it('a balance that changed meanwhile is re-read, explained, and the next try gets a fresh key', async () => {
    const read = wallet(200);
    const create = vi.spyOn(consult, 'createBooking').mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409, data: { error: 'Your wallet balance just changed. Please check the amount and try again' } },
    });
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    await tap($('wallet-toggle'));
    read.mockResolvedValue({ balance: 50, transactions: [] } as never);

    await tap(byLabel('Pay ₹300'));
    expect(text()).toContain('Your wallet balance just changed. Check the amount below and try again.');
    expect(router.replace).not.toHaveBeenCalled();
    expect(attemptKeys()).toEqual([]);
    expect(byLabel('Pay ₹450')).not.toBeNull();

    create.mockResolvedValue(created({ amountPaise: 45000, feePaise: 50000, walletPaise: 5000 }));
    await tap(byLabel('Pay ₹450'));
    expect(create.mock.calls[1][0]).toMatchObject({ useWallet: true, expectedWalletPaise: 5000 });
    expect(create.mock.calls[1][0].idempotencyKey).not.toBe(create.mock.calls[0][0].idempotencyKey);
  });

  it('a wallet that went to zero drops the tick and the line', async () => {
    const read = wallet(200);
    vi.spyOn(consult, 'createBooking').mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409, data: { error: 'Your wallet balance just changed. Please check the amount and try again' } },
    });
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    await tap($('wallet-toggle'));
    read.mockResolvedValue({ balance: 0, transactions: [] } as never);
    await tap(byLabel('Pay ₹300'));
    expect($('wallet-toggle')).toBeNull();
    expect(byLabel('Pay ₹500')).not.toBeNull();
  });

  it('after a try with an unknown outcome, the tick stays put so the retry replays the same key', async () => {
    wallet(200);
    const create = vi.spyOn(consult, 'createBooking').mockRejectedValueOnce({ isAxiosError: true });
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('wallet-toggle')).not.toBeNull());
    await tap($('wallet-toggle'));
    await tap(byLabel('Pay ₹300'));
    expect(text()).toContain('We could not reach the server.');
    expect($('wallet-toggle')?.getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('Your last try may still be going through, so try again with the same choice.');
    await tap($('wallet-toggle'));
    expect($('wallet-toggle')?.getAttribute('aria-checked')).toBe('true');

    create.mockResolvedValue(created({ amountPaise: 30000, feePaise: 50000, walletPaise: 20000 }));
    await tap(byLabel('Pay ₹300'));
    expect(create.mock.calls[1][0].idempotencyKey).toBe(create.mock.calls[0][0].idempotencyKey);
  });

  it('a free consultation never says it is paid from the wallet', async () => {
    wallet(200);
    vi.mocked(consult.doctor).mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 0, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(text()).toContain('Review and pay'));
    await flush();
    expect($('wallet-toggle')).toBeNull();
    expect(text()).not.toContain('from wallet');
    expect(text()).not.toContain('Paid from your DocNow wallet');
  });

  it('a ₹1 fee the wallet cannot cover leaves it nothing to pay (card minimum), so there is no tick', async () => {
    wallet(0.5);
    vi.mocked(consult.doctor).mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 1, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(text()).toContain('Review and pay'));
    await flush();
    expect($('wallet-toggle')).toBeNull();
    expect(byLabel('Pay ₹1')).not.toBeNull();
  });

  it('a wallet that cannot be read leaves card payment as it was', async () => {
    vi.spyOn(account, 'wallet').mockRejectedValue(new Error('down'));
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(text()).toContain('Review and pay'));
    await flush();
    expect($('wallet-toggle')).toBeNull();
    expect(byLabel('Pay ₹500')).not.toBeNull();
  });
});

function booking(over: Partial<BookingView> = {}): BookingView {
  return {
    consultationId: 'c1', status: 'CONFIRMED', razorpayOrderId: null, amountPaise: 30000, feePaise: 50000, walletPaise: 20000, currency: 'INR',
    keyId: null, holdExpiresAt: '2099-01-01T04:10:00Z', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z',
    doctorId: 'd1', doctorName: 'Dr Rao', specialty: 'GP', patientId: 'p-self', patientName: 'Asha',
    paymentCaptured: true, underStaffCheck: false, refundPaise: 0, refundStatus: null, type: 'VIDEO', hasPrescription: false, ...over,
  } as BookingView;
}

describe('settled bookings', () => {
  it('forget the key however the booking was paid', async () => {
    const plain = await keyFor('s1', 'p-self');
    const withWallet = await keyFor('s1', 'p-self', 'wallet');
    await forgetKeys('s1', 'p-self');
    expect(attemptKeys()).toEqual([]);
    expect(await keyFor('s1', 'p-self')).not.toBe(plain);
    expect(await keyFor('s1', 'p-self', 'wallet')).not.toBe(withWallet);
  });
});

describe('after booking', () => {
  it('the booking card shows the whole fee, card and wallet together', async () => {
    await render(<BookingCard booking={booking()} />);
    expect(text()).toContain('For Asha · ₹500');
  });

  it('cancelling says where each part of the refund goes', async () => {
    vi.spyOn(consult, 'cancelPreview').mockResolvedValue({ percent: 50, refundPaise: 25000, paidPaise: 50000, walletPaidPaise: 20000, walletRefundPaise: 10000 } as never);
    vi.spyOn(consult, 'cancel').mockResolvedValue({ status: 'REFUNDED', refundPaise: 25000, walletRefundPaise: 10000, refundStatus: 'PENDING' });
    await render(<CancelSheet visible bookingId="c1" unpaid={false} onClose={vi.fn()} onCancelled={vi.fn()} />);
    await waitFor(() => expect(text()).toContain('It goes back the way you paid: ₹100 back to your DocNow wallet and ₹150 to your card/UPI.'));

    await tap(byLabel('Cancel booking'));
    await waitFor(() => expect(text()).toContain('Booking cancelled'));
    expect(text()).toContain('Refund: ₹100 back to your DocNow wallet and ₹150 to your card/UPI.');
    expect(text()).toContain('Your refund is on its way.');
    expect(text()).not.toContain('original payment method');
  });

  it('a card-only cancellation reads as before', async () => {
    vi.spyOn(consult, 'cancelPreview').mockResolvedValue({ percent: 100, refundPaise: 50000, paidPaise: 50000 } as never);
    vi.spyOn(consult, 'cancel').mockResolvedValue({ status: 'REFUNDED', refundPaise: 50000, refundStatus: 'PENDING' });
    await render(<CancelSheet visible bookingId="c1" unpaid={false} onClose={vi.fn()} onCancelled={vi.fn()} />);
    await waitFor(() => expect(text()).toContain('About ₹500 will be refunded'));
    expect(text()).not.toContain('goes back the way you paid');
    await tap(byLabel('Cancel booking'));
    await waitFor(() => expect(text()).toContain('Booking cancelled'));
    expect(text()).toContain('Your refund is on its way to your original payment method.');
  });
});
