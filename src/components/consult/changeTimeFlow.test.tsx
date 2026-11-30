import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BookingScreen from '@/app/consult/booking/[id]';
import { consult } from '@/lib/consult/api';
import { SLOT_GONE } from '@/lib/consult/changeTime';
import type { BookingView, SelfReschedule, Slot } from '@/lib/consult/types';
import { cleanup, deferred, flush, render, waitFor } from '@/test-utils/render';
import { BookingCard } from './booking-card';
import { CancelSheet } from './cancel-sheet';
import { ChangeTimeSheet } from './change-time-sheet';

const params = vi.hoisted(() => ({ current: { id: 'c1' } as Record<string, string> }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => params.current,
  Stack: { Screen: () => null },
}));
// Android back reaches the sheet as the Modal's onRequestClose; keep the latest one to call it.
const modal = vi.hoisted(() => ({ requestClose: null as null | (() => void) }));
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<typeof import('react-native')>();
  const { createElement } = await import('react');
  const Modal = (props: import('react-native').ModalProps) => {
    if (props.visible) modal.requestClose = props.onRequestClose as () => void;
    return createElement(rn.Modal, props);
  };
  return { ...rn, Modal };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
// The booking screen's call and notification parts are not under test here.
vi.mock('@/components/consult/call-room-view', () => ({ CallRoomView: () => null }));
vi.mock('@/components/consult/join-panel', () => ({ JoinPanel: () => null }));
vi.mock('@/components/notifications/notification-prompt', () => ({ NotificationPrompt: () => null }));
vi.mock('@/components/consult/payment-status', () => ({ PaymentStatus: () => null, ConfirmingNotice: () => null, CheckingNotice: () => null }));
vi.mock('@/components/consult/waiting-room', () => ({ WaitingRoom: () => null, InCallDelay: () => null }));
vi.mock('@/components/consult/patient-prescription', () => ({ PatientPrescription: () => null }));
vi.mock('@/components/consult/prescription-timeline', () => ({ PrescriptionTimeline: () => null }));
const flowState = vi.hoisted(() => ({ booking: null as BookingView | null, refetch: vi.fn() }));
vi.mock('@/hooks/use-booking-flow', () => ({
  useBookingFlow: () => ({
    booking: flowState.booking,
    decision: flowState.booking ? { kind: 'result', result: 'confirmed' } : null,
    loading: false,
    error: null,
    refetch: flowState.refetch,
    pay: vi.fn(),
    opening: false,
    paidHere: false,
    secondsLeft: 0,
    announcement: '',
    payNote: null,
  }),
}));

const DAY = 86_400_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const RULES: SelfReschedule = { allowed: true, reason: null, used: 0, max: 2, cutoffMinutes: 120, deadline: later(DAY), minLeadMinutes: 15 };

function booking(over: Partial<BookingView> = {}): BookingView & { selfReschedule: SelfReschedule } {
  return {
    consultationId: 'c1',
    status: 'CONFIRMED',
    razorpayOrderId: 'order_1',
    amountPaise: 50000,
    currency: 'INR',
    keyId: null,
    holdExpiresAt: later(-DAY),
    startsAt: later(DAY),
    endsAt: later(DAY + 15 * 60_000),
    doctorId: 'd1',
    doctorName: 'Meera',
    specialty: 'General Physician',
    patientId: 'p1',
    patientName: 'Asha',
    paymentCaptured: true,
    underStaffCheck: false,
    refundPaise: 0,
    refundStatus: null,
    selfReschedule: RULES,
    ...over,
  } as BookingView & { selfReschedule: SelfReschedule };
}
const slotA: Slot = { id: 's-a', startsAt: later(2 * DAY), endsAt: later(2 * DAY + 15 * 60_000) };
const slotB: Slot = { id: 's-b', startsAt: later(3 * DAY), endsAt: later(3 * DAY + 15 * 60_000) };

const text = () => document.body.textContent ?? '';
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const byLabelStart = (prefix: string) => document.querySelector<HTMLElement>(`[aria-label^="${prefix}"]`);
async function click(el: HTMLElement | null) {
  if (!el) throw new Error('Nothing to click');
  await act(async () => el.click());
}
const firstSlot = () => document.querySelector<HTMLElement>('[role="radio"]');
/** React Query hands results over on a timer (setTimeout 0), so let one pass, then settle promises. */
async function settle() {
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  await flush();
}

function withQuery(ui: ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

let onChanged: ReturnType<typeof vi.fn<(b: BookingView) => void>>;
let onStale: ReturnType<typeof vi.fn<(message: string) => void>>;
let onClose: ReturnType<typeof vi.fn<() => void>>;
async function mountSheet(b = booking()) {
  onChanged = vi.fn<(b: BookingView) => void>();
  onStale = vi.fn<(message: string) => void>();
  onClose = vi.fn<() => void>();
  await render(withQuery(<ChangeTimeSheet visible booking={b} onClose={onClose} onChanged={onChanged} onStale={onStale} />));
  await settle();
}
const axiosError = (status: number, error: string) => Object.assign(new Error(error), { isAxiosError: true, response: { status, data: { error } } });
const axios409 = (error: string) => axiosError(409, error);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(router.push).mockReset();
  params.current = { id: 'c1' };
  flowState.booking = null;
  flowState.refetch.mockReset();
});
afterEach(async () => cleanup());

describe('change-time sheet', () => {
  it('shows the rules and moves to the picked time', async () => {
    vi.spyOn(consult, 'slots').mockResolvedValue([slotA, slotB]);
    const change = vi.spyOn(consult, 'changeTime').mockResolvedValue({ ...booking(), startsAt: slotA.startsAt });
    await mountSheet();
    expect(text()).toContain('2 of 2 changes left');
    expect(byLabel('Pick a new time')?.getAttribute('aria-disabled')).toBe('true');

    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await flush();
    expect(change).toHaveBeenCalledWith('c1', 's-a');
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ startsAt: slotA.startsAt }));
  });

  it('when someone else took the time, says so and shows fresh times', async () => {
    const slots = vi.spyOn(consult, 'slots').mockResolvedValueOnce([slotA, slotB]).mockResolvedValueOnce([slotB]);
    vi.spyOn(consult, 'changeTime').mockRejectedValue(axios409(SLOT_GONE));
    await mountSheet();
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await waitFor(() => expect(slots).toHaveBeenCalledTimes(2));
    await settle();
    expect(text()).toContain(SLOT_GONE);
    expect(onChanged).not.toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
    // The choice is cleared, so nothing can be sent until a fresh time is picked.
    expect(byLabel('Pick a new time')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('when the booking itself can no longer move (cutoff passed), hands back to the screen', async () => {
    const slots = vi.spyOn(consult, 'slots').mockResolvedValue([slotA]);
    vi.spyOn(consult, 'changeTime').mockRejectedValue(axios409('The time can be changed only until 2 hours before the start.'));
    await mountSheet();
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await flush();
    expect(onStale).toHaveBeenCalledWith('The time can be changed only until 2 hours before the start.');
    expect(slots).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, 'This time starts too soon. Please pick a later time.'],
    [404, 'Slot not available'],
  ])('a %i about the picked time clears it and shows fresh times', async (status, error) => {
    const slots = vi.spyOn(consult, 'slots').mockResolvedValueOnce([slotA, slotB]).mockResolvedValueOnce([slotB]);
    vi.spyOn(consult, 'changeTime').mockRejectedValue(axiosError(status, error));
    await mountSheet();
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await waitFor(() => expect(slots).toHaveBeenCalledTimes(2));
    await settle();
    expect(text()).toContain(error);
    expect(onStale).not.toHaveBeenCalled();
    expect(byLabel('Pick a new time')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('back (Escape on web) does not close the sheet while the move is being sent', async () => {
    vi.spyOn(consult, 'slots').mockResolvedValue([slotA]);
    const pending = deferred<BookingView>();
    vi.spyOn(consult, 'changeTime').mockReturnValue(pending.promise);
    await mountSheet();
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await act(async () => modal.requestClose?.());
    expect(onClose).not.toHaveBeenCalled();
    pending.resolve({ ...booking(), startsAt: slotA.startsAt });
    await flush();
    expect(onChanged).toHaveBeenCalled();
    // Not busy any more: back closes again.
    await act(async () => modal.requestClose?.());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides the current time and times sooner than the booking's lead time", async () => {
    const b = booking({ selfReschedule: { ...RULES, minLeadMinutes: 60 } });
    vi.spyOn(consult, 'slots').mockResolvedValue([
      { id: 's-soon', startsAt: later(30 * 60_000), endsAt: later(45 * 60_000) },
      { id: 's-now', startsAt: b.startsAt, endsAt: b.endsAt },
    ]);
    await mountSheet(b);
    expect(text()).toContain('Dr. Meera has no other free times right now');
    expect(firstSlot()).toBeNull();
  });

  it('a failed load offers Try again', async () => {
    const slots = vi.spyOn(consult, 'slots').mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce([slotA]);
    await mountSheet();
    expect(text()).toContain('We could not load free times.');
    await click(byLabel('Try again'));
    await settle();
    expect(firstSlot()).not.toBeNull();
    expect(slots).toHaveBeenCalledTimes(2);
  });
});

describe('Change time on My Consultations', () => {
  it('opens the booking with the sheet when allowed', async () => {
    await render(<BookingCard booking={booking()} />);
    await click(byLabelStart('Change time,'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c1', change: '1' } });
  });

  it('is not offered when the server says no, to the family member, or by older servers', async () => {
    await render(<BookingCard booking={booking({ selfReschedule: { ...RULES, allowed: false, reason: 'No' } })} />);
    await render(<BookingCard booking={booking({ isBookedForYou: true })} />);
    await render(<BookingCard booking={booking({ selfReschedule: undefined })} />);
    expect(byLabelStart('Change time,')).toBeNull();
  });
});

describe('booking screen', () => {
  it('opens the sheet straight away from ?change=1 and confirms the move', async () => {
    params.current = { id: 'c1', change: '1' };
    flowState.booking = booking();
    // The reload after the move returns the booking at its new time.
    flowState.refetch.mockImplementation(() => void (flowState.booking = booking({ startsAt: slotA.startsAt })));
    vi.spyOn(consult, 'slots').mockResolvedValue([slotA]);
    vi.spyOn(consult, 'changeTime').mockResolvedValue({ ...booking(), startsAt: slotA.startsAt });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect(text()).toContain('Change the time');
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await flush();
    expect(text()).toContain('Dr. Meera has the new time.');
    expect(flowState.refetch).toHaveBeenCalled();
  });

  it('after a move, refreshes the doctor\'s free times and drops the notice once the booking is cancelled', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    params.current = { id: 'c1', change: '1' };
    flowState.booking = booking();
    vi.spyOn(consult, 'slots').mockResolvedValue([slotA]);
    vi.spyOn(consult, 'changeTime').mockResolvedValue({ ...booking(), startsAt: slotA.startsAt });
    const view = await render(withQuery(<BookingScreen />, client));
    await settle();
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await flush();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['consult', 'slots', 'd1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['consult', 'bookings'] });

    flowState.booking = booking({ startsAt: slotA.startsAt });
    await view.rerender(withQuery(<BookingScreen />, client));
    expect(text()).toContain('has the new time.');
    flowState.booking = booking({ startsAt: slotA.startsAt, status: 'CANCELLED' });
    await view.rerender(withQuery(<BookingScreen />, client));
    expect(text()).not.toContain('has the new time.');
  });

  it('when the booking changed elsewhere, closes the sheet and says why on the screen', async () => {
    const message = 'Your consultation changed meanwhile. Please refresh and try again.';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    params.current = { id: 'c1', change: '1' };
    flowState.booking = booking();
    vi.spyOn(consult, 'slots').mockResolvedValue([slotA]);
    vi.spyOn(consult, 'changeTime').mockRejectedValue(axios409(message));
    await render(withQuery(<BookingScreen />, client));
    await settle();
    await click(firstSlot());
    await click(byLabelStart('Move to'));
    await flush();
    expect(text()).not.toContain('Change the time');
    expect(text()).toContain(message);
    expect(flowState.refetch).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['consult', 'bookings'] });
  });

  it('says why the time can no longer be changed, without a button', async () => {
    const reason = 'You have already changed the time 2 times, the most allowed.';
    flowState.booking = booking({ selfReschedule: { ...RULES, allowed: false, used: 2, reason } });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect(text()).toContain(reason);
    expect(byLabel('Change time')).toBeNull();
  });
});

describe('cancel after a change', () => {
  it('says the refund counts from the earliest time', async () => {
    vi.spyOn(consult, 'cancelPreview').mockResolvedValue({ percent: 100, refundPaise: 50000, paidPaise: 50000, refundBasisStartsAt: '2026-12-02T05:00:00.000Z' });
    await render(<CancelSheet visible bookingId="c1" unpaid={false} onClose={() => {}} onCancelled={() => {}} />);
    await flush();
    expect(text()).toContain('the refund counts from the earliest time it had');
  });
});
