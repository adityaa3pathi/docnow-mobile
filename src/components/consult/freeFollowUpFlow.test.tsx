import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BookScreen from '@/app/consult/book';
import BookingScreen from '@/app/consult/booking/[id]';
import { account } from '@/lib/account/api';
import { consult, people, type Person } from '@/lib/consult/api';
import type { BookingFollowUp, BookingView } from '@/lib/consult/types';
import { addDays, istToday } from '@/lib/consult/followUp';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { FollowUpCard } from './follow-up-card';
import { FreeFollowUpCard } from './free-follow-up-card';
import type { FreeFollowUp } from '@/lib/consult/types';

const params = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => params.current,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Asha', mobile: '9876543210' }, signOut: vi.fn() }) }));
vi.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    default: {
      getItem: vi.fn(async (k: string) => store.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => void store.set(k, v)),
      removeItem: vi.fn(async (k: string) => void store.delete(k)),
      getAllKeys: vi.fn(async () => [...store.keys()]),
      clear: () => store.clear(),
    },
  };
});
let uuid = 0;
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++uuid}` }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));
// The booking screen's other parts are not under test here.
vi.mock('@/components/consult/call-room-view', () => ({ CallRoomView: () => null }));
vi.mock('@/components/consult/chat-panel', () => ({ ChatPanel: () => null }));
vi.mock('@/components/consult/join-panel', () => ({ JoinPanel: () => null }));
vi.mock('@/components/notifications/notification-prompt', () => ({ NotificationPrompt: () => null }));
vi.mock('@/components/consult/payment-status', () => ({ PaymentStatus: () => null, ConfirmingNotice: () => null, CheckingNotice: () => null }));
vi.mock('@/components/consult/waiting-room', () => ({ WaitingRoom: () => null, InCallDelay: () => null }));
vi.mock('@/components/consult/patient-prescription', () => ({ PatientPrescription: () => null }));
vi.mock('@/components/consult/prescription-timeline', () => ({ PrescriptionTimeline: () => null }));
const flowState = vi.hoisted(() => ({ booking: null as BookingView | null }));
vi.mock('@/hooks/use-booking-flow', () => ({
  useBookingFlow: () => ({
    booking: flowState.booking,
    decision: flowState.booking ? { kind: 'result', result: 'confirmed' } : null,
    loading: false,
    error: null,
    refetch: vi.fn(),
    pay: vi.fn(),
    opening: false,
    paidHere: false,
    secondsLeft: 0,
    announcement: '',
    payNote: null,
  }),
}));

const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null, what = '') {
  if (!el) throw new Error(`Element not found ${what}`);
  await act(async () => el.click());
}
const tapLabel = (label: string) => tap(byLabel(label), label);
async function typeInto(el: HTMLElement | null, value: string) {
  if (!el) throw new Error('No input');
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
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

const HOUR = 3_600_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const IN_TWO_WEEKS = addDays(istToday(), 14);
const open: BookingFollowUp = { on: IN_TWO_WEEKS, days: null, note: 'Review sugar readings', booked: null };
const completed = (over: Partial<BookingView> = {}): BookingView => ({
  consultationId: 'c1', status: 'COMPLETED', razorpayOrderId: 'order_1', amountPaise: 50000, currency: 'INR', keyId: null,
  holdExpiresAt: later(-HOUR), startsAt: later(-HOUR), endsAt: later(-HOUR / 2), doctorId: 'd1', doctorName: 'Meera',
  specialty: 'General Physician', patientId: 'p-mum', patientName: 'Mum', paymentCaptured: true, refundPaise: 0, refundStatus: null,
  followUp: open, ...over,
} as BookingView);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(router.push).mockClear();
  vi.mocked(router.replace).mockClear();
  params.current = {};
  flowState.booking = null;
  (AsyncStorage as unknown as { clear: () => void }).clear();
});
afterEach(async () => cleanup());


const UNTIL = addDays(istToday(), 5);
const base = { visitId: 'c1', doctorId: 'd1', patientId: 'p-mum' };
const available: FreeFollowUp = { ...base, state: 'AVAILABLE', kind: 'FREE', until: UNTIL, untilAt: '', doctorMissedAt: null };

describe('Free follow-up card', () => {
  it('offers the free follow-up and opens the doctor in free mode', async () => {
    await render(<FreeFollowUpCard freeFollowUp={available} doctorName="Meera" bookingId="c1" onChange={vi.fn()} />);
    expect(text()).toContain('Book a follow-up with Dr. Meera at no charge by');
    await tapLabel('Book a free follow-up with Dr. Meera');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/consult/doctor/[id]', params: { id: 'd1', patientId: 'p-mum', followUpOf: 'c1', until: UNTIL } });
  });

  it('shows nothing on the booked follow-up itself', async () => {
    const booked: FreeFollowUp = { ...base, state: 'BOOKED', kind: 'FREE', booked: { consultationId: 'c2', startsAt: later(HOUR) } };
    await render(<FreeFollowUpCard freeFollowUp={booked} doctorName="Meera" bookingId="c2" onChange={vi.fn()} />);
    expect($('free-follow-up-card')).toBeNull();
  });

  it('checks the query, sends it trimmed, then reloads', async () => {
    const post = vi.spyOn(consult, 'raiseFollowUpQuery').mockResolvedValue({ freeFollowUp: null });
    const onChange = vi.fn();
    const q: FreeFollowUp = { ...base, state: 'QUERY', reason: 'MISSED_TWICE', canRaiseQuery: true, query: null };
    await render(<FreeFollowUpCard freeFollowUp={q} doctorName="Meera" bookingId="c3" onChange={onChange} />);
    expect(text()).toContain('missed your free follow-up twice');
    await typeInto(byLabel('What happened?'), 'short');
    await tapLabel('Send query');
    expect(text()).toContain('at least 10');
    expect(post).not.toHaveBeenCalled();
    await typeInto(byLabel('What happened?'), '  The doctor never joined either time.  ');
    await tapLabel('Send query');
    await flush();
    expect(post).toHaveBeenCalledWith('c3', 'The doctor never joined either time.');
    expect(onChange).toHaveBeenCalled();
  });

  it('shows the sent query and our reply', async () => {
    const q: FreeFollowUp = {
      ...base, state: 'QUERY', reason: 'MISSED_TWICE', canRaiseQuery: false,
      query: { status: 'RESOLVED', message: 'Doctor missed twice', reply: 'Refunded ₹500 to your wallet', createdAt: later(-HOUR), repliedAt: later(-HOUR / 2), resolvedAt: later(-HOUR / 2) },
    };
    await render(<FreeFollowUpCard freeFollowUp={q} doctorName="Meera" bookingId="c1" onChange={vi.fn()} />);
    expect(text()).toContain('Doctor missed twice');
    expect(text()).toContain('Resolved');
    expect(text()).toContain('Refunded ₹500 to your wallet');
    expect(byLabel('Send query')).toBeNull();
  });
});

describe('Free follow-up on the booking screen', () => {
  it('the doctor follow-up card books the free one (one button), with its last day', async () => {
    params.current = { id: 'c1' };
    flowState.booking = completed({ freeFollowUp: available });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('free-follow-up-card')).toBeNull();
    expect(text()).toContain('Free if you book a time by');
    await tapLabel('Book a free follow-up with Dr. Meera');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/consult/doctor/[id]', params: { id: 'd1', patientId: 'p-mum', followUpOf: 'c1', until: UNTIL } });
  });

  it('without a doctor follow-up, shows the free card; a follow-up booking shows as free', async () => {
    params.current = { id: 'c1' };
    flowState.booking = completed({ followUp: null, freeFollowUp: available });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('free-follow-up-card')).not.toBeNull();
    await cleanup();
    flowState.booking = completed({ consultationId: 'c2', status: 'CONFIRMED', followUp: null, isFollowUp: true, followUpOfId: 'c1', amountPaise: 0, feePaise: 0 } as Partial<BookingView>);
    await render(withQuery(<BookingScreen />));
    await settle();
    expect(text()).toContain('Free follow-up');
  });
});

describe('Free follow-up safety', () => {
  it('the rebook says the doctor missed it, on the doctor follow-up card', async () => {
    params.current = { id: 'c1' };
    flowState.booking = completed({ freeFollowUp: { ...available, kind: 'REBOOK', doctorMissedAt: later(-HOUR) } });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect(text()).toContain('Dr. Meera missed your follow-up. You can book one more free follow-up by');
  });
});

describe('Booking the free follow-up', () => {
  const SELF: Person = { id: 'p-self', name: 'Asha', relation: 'Self', age: 34, gender: 'Female', allergies: [], allergiesConfirmedAt: '2026-11-29T10:00:00Z' };
  const MUM: Person = { ...SELF, id: 'p-mum', name: 'Mum', relation: 'Mother', age: 60, phone: '9876500000', preferredLanguage: 'hi', allergies: [], allergiesConfirmedAt: '2026-11-29T10:00:00Z' };

  it('is free: only the visit person, no promo or wallet, and sends followUpOf', async () => {
    params.current = { doctorId: 'd1', slotId: 's1', patientId: 'p-mum', followUpOf: 'c1', until: UNTIL };
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(people, 'list').mockResolvedValue([SELF, MUM]);
    vi.spyOn(people, 'updateIntake').mockImplementation(async (_id, patch) => ({ ...MUM, ...(patch as object) }) as never);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([{ id: 's1', startsAt: later(48 * HOUR), endsAt: later(48 * HOUR + 900_000) }] as never);
    const promos = vi.spyOn(consult, 'promos').mockResolvedValue([]);
    vi.spyOn(account, 'wallet').mockResolvedValue({ balance: 300, transactions: [] } as never);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue({ consultationId: 'c9', status: 'CONFIRMED', amountPaise: 0 } as never);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(byLabel('Book free follow-up')).not.toBeNull());
    await flush();
    expect(text()).toContain('Review your free follow-up');
    expect(text()).toContain('Visit is for Mum');
    expect(text()).not.toContain('Asha');
    expect(text()).not.toContain('Use DocNow wallet');
    expect(promos).not.toHaveBeenCalled();
    await tapLabel('Book free follow-up');
    await settle();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ slotId: 's1', patientId: 'p-mum', followUpOf: 'c1' }));
    const body = create.mock.calls[0][0];
    expect(body.useWallet).toBeUndefined();
    expect(body.promoCode).toBeUndefined();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c9', booked: '1' } });
  });

  it('never opens checkout when the server did not make it free', async () => {
    params.current = { doctorId: 'd1', slotId: 's1', patientId: 'p-mum', followUpOf: 'c1', until: UNTIL };
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(people, 'list').mockResolvedValue([SELF, MUM]);
    vi.spyOn(people, 'updateIntake').mockImplementation(async (_id, patch) => ({ ...MUM, ...(patch as object) }) as never);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([{ id: 's1', startsAt: later(48 * HOUR), endsAt: later(48 * HOUR + 900_000) }] as never);
    vi.spyOn(consult, 'promos').mockResolvedValue([]);
    vi.spyOn(account, 'wallet').mockResolvedValue({ balance: 0, transactions: [] } as never);
    vi.spyOn(consult, 'createBooking').mockResolvedValue({ consultationId: 'c9', status: 'PENDING_PAYMENT', amountPaise: 50000 } as never);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(byLabel('Book free follow-up')).not.toBeNull());
    await tapLabel('Book free follow-up');
    await settle();
    expect(text()).toContain('This booking was not made free, so we did not open payment');
    expect(router.replace).not.toHaveBeenCalled();
  });
});
