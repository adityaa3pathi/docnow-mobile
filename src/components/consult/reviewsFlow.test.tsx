import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RateDocNowScreen from '@/app/account/rate';
import BookingScreen from '@/app/consult/booking/[id]';
import DoctorScreen from '@/app/consult/doctor/[id]';
import DoctorReviewsScreen from '@/app/doctor/reviews';
import { consult, doctor as doctorApi } from '@/lib/consult/api';
import type { BookingView, DoctorPublicProfile, DoctorReviewPage, OwnReview, PublicReview, ReviewPage } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { DoctorCard } from './doctor-card';
import { RateDoctorCard } from './rate-doctor-card';

const params = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => params.current,
  Stack: { Screen: () => null },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@/components/ui/light-status-bar', () => ({ LightStatusBar: () => null }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
// The booking screen's other parts are not under test here.
vi.mock('@/components/consult/call-room-view', () => ({ CallRoomView: () => null }));
vi.mock('@/components/consult/chat-panel', () => ({ ChatPanel: () => null }));
vi.mock('@/components/consult/join-panel', () => ({ JoinPanel: () => null }));
vi.mock('@/components/notifications/notification-prompt', () => ({ NotificationPrompt: () => null }));
vi.mock('@/components/consult/payment-status', () => ({ PaymentStatus: () => null, ConfirmingNotice: () => null, CheckingNotice: () => null }));
vi.mock('@/components/consult/waiting-room', () => ({ WaitingRoom: () => null, InCallDelay: () => null }));
vi.mock('@/components/consult/patient-prescription', () => ({ PatientPrescription: () => null }));
vi.mock('@/components/consult/prescription-timeline', () => ({ PrescriptionTimeline: () => null }));
const flowState = vi.hoisted(() => ({ booking: null as BookingView | null, refetch: (() => undefined) as () => void }));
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

const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null, what = '') {
  if (!el) throw new Error(`Element not found ${what}`);
  await act(async () => el.click());
}
const tapLabel = (label: string) => tap(byLabel(label), label);
async function typeReview(value: string) {
  const el = document.querySelector<HTMLTextAreaElement>('[data-testid="review-text"]');
  if (!el) throw new Error('No review box');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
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
const axiosError = (status: number, error: string) => ({ isAxiosError: true, response: { status, data: { error } } });

const HOUR = 3_600_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const pub = (id: string, over: Partial<PublicReview> = {}): PublicReview => ({
  id, rating: 5, text: `Review ${id}`, createdOn: '2026-11-24', editedByDocNow: false, reply: null, ...over,
});
const own = (over: Partial<OwnReview> = {}): OwnReview => ({ ...pub('mine', { rating: 4, text: 'Kind and clear' }), status: 'VISIBLE', ...over });
const openState = { review: null, canReview: true, closesAt: later(40 * HOUR) };

beforeEach(() => {
  vi.restoreAllMocks();
  params.current = {};
  flowState.booking = null;
  flowState.refetch = vi.fn();
});
afterEach(async () => {
  await cleanup();
});

describe('Rate your doctor on the booking', () => {
  it('asks for stars before sending, then sends rating and trimmed words and shows the review', async () => {
    const send = vi.spyOn(consult, 'review').mockResolvedValue(own());
    const reviewed = vi.fn();
    await render(<RateDoctorCard bookingId="c1" doctorName="Meera" state={openState} onReviewed={reviewed} />);
    expect(text()).toContain('How was your consultation with Dr. Meera?');
    expect(text()).toContain('You can rate until');

    await tapLabel('Send review');
    expect(text()).toContain('Choose 1 to 5 stars');
    expect(send).not.toHaveBeenCalled();

    await tap($('star-4'), 'star 4');
    expect($('star-4')?.getAttribute('aria-checked')).toBe('true');
    expect(text()).toContain('Good');
    expect(text()).not.toContain('Choose 1 to 5 stars');
    await typeReview('  Kind and clear  ');
    await tapLabel('Send review');
    await flush();
    expect(send).toHaveBeenCalledWith('c1', { rating: 4, text: 'Kind and clear' });
    expect(reviewed).toHaveBeenCalled();
    expect(text()).toContain('Thanks for rating Dr. Meera');
    expect(byLabel('4 out of 5. Your review. 24 Nov 2026. Kind and clear')).not.toBeNull();
    expect($('review-text')).toBeNull();
  });

  it("shows the server's message when the window has closed", async () => {
    vi.spyOn(consult, 'review').mockRejectedValue(axiosError(409, 'Reviews close 48 hours after the consultation'));
    await render(<RateDoctorCard bookingId="c1" doctorName="Meera" state={openState} />);
    await tap($('star-5'), 'star 5');
    await tapLabel('Send review');
    await flush();
    expect(text()).toContain('Reviews close 48 hours after the consultation');
    expect($('review-text')).not.toBeNull();
  });

  it('re-reads the booking when the server refuses, and keeps the reason when that closes the card', async () => {
    vi.spyOn(consult, 'review').mockRejectedValue(axiosError(409, 'Reviews close 48 hours after the consultation'));
    const stale = vi.fn();
    const ui = (state: typeof openState | { review: null; canReview: false; closesAt: null }) => (
      <RateDoctorCard bookingId="c1" doctorName="Meera" state={state} onStale={stale} />
    );
    const view = await render(ui(openState));
    await tap($('star-5'), 'star 5');
    await tapLabel('Send review');
    await flush();
    expect(stale).toHaveBeenCalledTimes(1);
    // The re-read says it is closed now: no form, but the reason stays.
    await view.rerender(ui({ review: null, canReview: false, closesAt: null }));
    expect($('review-text')).toBeNull();
    expect($('rate-doctor-card')?.textContent).toContain('Reviews close 48 hours after the consultation');
  });

  it('does not re-read the booking for a plain network failure', async () => {
    vi.spyOn(consult, 'review').mockRejectedValue({ isAxiosError: true });
    const stale = vi.fn();
    await render(<RateDoctorCard bookingId="c1" doctorName="Meera" state={openState} onStale={stale} />);
    await tap($('star-5'), 'star 5');
    await tapLabel('Send review');
    await flush();
    expect(stale).not.toHaveBeenCalled();
    expect(text()).toContain('We could not reach the server');
  });

  it('shows nothing when closed and unwritten, and a note on a hidden review', async () => {
    await render(<RateDoctorCard bookingId="c1" doctorName="Dr Meera" state={{ review: null, canReview: false, closesAt: null }} />);
    expect($('rate-doctor-card')).toBeNull();
    await cleanup();
    await render(<RateDoctorCard bookingId="c1" doctorName="Dr Meera" state={{ review: own({ status: 'HIDDEN' }), canReview: false, closesAt: null }} />);
    expect(text()).toContain('Thanks for rating Dr Meera');
    expect(text()).toContain('DocNow is not showing this review publicly right now.');
    expect($('review-text')).toBeNull();
  });

  it('sits on a completed booking and reads the booking again after sending', async () => {
    params.current = { id: 'c1', review: '1' };
    flowState.booking = {
      consultationId: 'c1', status: 'COMPLETED', razorpayOrderId: 'order_1', amountPaise: 50000, currency: 'INR', keyId: null,
      holdExpiresAt: later(-HOUR), startsAt: later(-HOUR), endsAt: later(-HOUR / 2), doctorId: 'd1', doctorName: 'Meera',
      specialty: 'General Physician', patientId: 'p1', patientName: 'Asha', paymentCaptured: true, refundPaise: 0, refundStatus: null,
      review: openState,
    } as BookingView;
    vi.spyOn(consult, 'review').mockResolvedValue(own());
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('rate-doctor-card')).not.toBeNull();
    await tap($('star-4'));
    await tapLabel('Send review');
    await flush();
    expect(flowState.refetch).toHaveBeenCalled();
  });
});

describe('Reviews on the doctor profile and list', () => {
  const profile = (over: Partial<DoctorPublicProfile> = {}): DoctorPublicProfile => ({
    id: 'd1', displayName: 'Dr Meera Rao', photoUrl: null, qualification: 'MBBS', experienceYears: 8, languages: ['English'], bio: null,
    consultationFee: 500, slotMinutes: 15, specialty: { id: 's1', name: 'General Physician', slug: 'gp' },
    registrationNumber: 'R1', registrationCouncil: 'DMC', rating: { average: 4.25, count: 4 }, ...over,
  });
  const page = (items: PublicReview[], p: number, total = 4): ReviewPage => ({ items, total, page: p, pageSize: 2, rating: { average: 4.3, count: total } });

  it('shows the rating and pages reviews without repeating one', async () => {
    params.current = { id: 'd1' };
    vi.spyOn(consult, 'doctor').mockResolvedValue(profile());
    vi.spyOn(consult, 'slots').mockResolvedValue([]);
    const load = vi.spyOn(consult, 'doctorReviews')
      .mockResolvedValueOnce(page([pub('a'), pub('b', { reply: { text: 'Thank you for the kind words', at: null }, editedByDocNow: true })], 1))
      .mockResolvedValueOnce(page([pub('b'), pub('c')], 2));
    await render(withQuery(<DoctorScreen />));
    await settle();
    await waitFor(() => expect($('review-a')).not.toBeNull());
    expect(load).toHaveBeenCalledWith('d1', 1);
    expect(byLabel('Patient rating: Rated 4.3 out of 5 from 4 reviews')).not.toBeNull();
    expect(text()).toContain('Verified patient');
    expect(text()).toContain('Reply from DocNow');
    expect(text()).toContain('Edited by DocNow to remove personal details');

    await tapLabel('Show more reviews (2)');
    await settle();
    expect(load).toHaveBeenLastCalledWith('d1', 2);
    expect(Array.from(document.querySelectorAll('[data-testid^="review-"]')).map((e) => e.getAttribute('data-testid')).filter((t) => /^review-[a-z]$/.test(t ?? ''))).toEqual(['review-a', 'review-b', 'review-c']);
    // Total 4 and page 2 of 2 is the end, even though one repeated.
    expect(text()).not.toContain('Show more reviews');
  });

  it('shows no rating below 3 reviews, and says when there are none', async () => {
    params.current = { id: 'd1' };
    vi.spyOn(consult, 'doctor').mockResolvedValue(profile({ rating: null }));
    vi.spyOn(consult, 'slots').mockResolvedValue([]);
    vi.spyOn(consult, 'doctorReviews').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10, rating: null });
    await render(withQuery(<DoctorScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('No reviews yet.'));
    expect(text()).not.toContain('Patient rating');
    expect($('rating-badge')).toBeNull();
  });

  it('puts the rating on the doctor card', async () => {
    await render(<DoctorCard doctor={profile()} />);
    expect(byLabel('Rated 4.3 out of 5 from 4 reviews')).not.toBeNull();
    expect(document.querySelector('[role="button"]')?.getAttribute('aria-label')).toContain('Rated 4.3 out of 5 from 4 reviews');
  });
});

describe('Profile › Rate DocNow', () => {
  it('sends a first review, then changes it', async () => {
    vi.spyOn(consult, 'myAppReview').mockResolvedValue({ review: null });
    const save = vi.spyOn(consult, 'saveAppReview')
      .mockResolvedValueOnce({ review: own({ rating: 3, text: null }) })
      .mockResolvedValueOnce({ review: own({ rating: 5, text: 'Much better now' }) });
    await render(withQuery(<RateDocNowScreen />));
    await settle();
    expect(byLabel('Cancel')).toBeNull();
    await tap($('star-3'));
    await tapLabel('Send review');
    await flush();
    expect(save).toHaveBeenCalledWith({ rating: 3 });
    expect(text()).toContain('Thanks, your review is saved.');

    await tapLabel('Change my review');
    expect($('star-3')?.getAttribute('aria-checked')).toBe('true');
    await tap($('star-5'));
    await typeReview('Much better now');
    await tapLabel('Save changes');
    await flush();
    expect(save).toHaveBeenLastCalledWith({ rating: 5, text: 'Much better now' });
    expect(text()).toContain('Much better now');
  });

  it('keeps the form and the words when a background re-read fails', async () => {
    const read = vi.spyOn(consult, 'myAppReview').mockResolvedValueOnce({ review: own() }).mockRejectedValue(axiosError(500, 'Server busy'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={client}><RateDocNowScreen /></QueryClientProvider>);
    await settle();
    await tapLabel('Change my review');
    await typeReview('Half typed');
    await act(async () => {
      await client.refetchQueries({ queryKey: ['consult', 'app-review'] });
    });
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    expect((document.querySelector('[data-testid="review-text"]') as HTMLTextAreaElement | null)?.value).toBe('Half typed');
  });

  it('keeps a removed review closed', async () => {
    vi.spyOn(consult, 'myAppReview').mockResolvedValue({ review: own({ status: 'DELETED' }) });
    await render(withQuery(<RateDocNowScreen />));
    await settle();
    expect(text()).toContain('DocNow removed this review.');
    expect(byLabel('Change my review')).toBeNull();
  });
});

describe("Doctor's Reviews", () => {
  const mine = (over: Partial<DoctorReviewPage> = {}): DoctorReviewPage => ({
    items: [pub('a', { rating: 4 }), pub('b')], total: 2, page: 1, pageSize: 10, average: 4.5, shownPublicly: false, minCountToShow: 3, ...over,
  });

  it('shows the average below the public threshold and says when it goes public', async () => {
    vi.spyOn(doctorApi, 'reviews').mockResolvedValue(mine());
    await render(withQuery(<DoctorReviewsScreen />));
    await settle();
    await waitFor(() => expect($('review-summary')).not.toBeNull());
    expect(byLabel('Your rating 4.5 out of 5 from 2 reviews')).not.toBeNull();
    expect(text()).toContain('Your rating shows on your profile once you have 3 reviews.');
    expect($('review-a')).not.toBeNull();
  });

  it('says when there are none yet, without a summary', async () => {
    vi.spyOn(doctorApi, 'reviews').mockResolvedValue(mine({ items: [], total: 0, average: null }));
    await render(withQuery(<DoctorReviewsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('No reviews yet. Patients can rate you for 48 hours after a consultation.'));
    expect($('review-summary')).toBeNull();
  });
});
