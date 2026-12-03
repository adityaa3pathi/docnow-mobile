import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NotificationsScreen from '@/app/account/notifications';
import BookingScreen from '@/app/consult/booking/[id]';
import { consult } from '@/lib/consult/api';
import type { MedicineReminders, NotificationPreferences } from '@/lib/consult/medicineReminders';
import type { BookingView } from '@/lib/consult/types';
import { cleanup, flush, render } from '@/test-utils/render';
import { MedicineRemindersCard } from './medicine-reminders-card';

const params = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => params.current,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Asha', mobile: '9876543210' }, signOut: vi.fn() }) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn(), getAllKeys: vi.fn(async () => []) },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
// The booking screen's other parts are not under test here.
vi.mock('@/components/consult/call-room-view', () => ({ CallRoomView: () => null }));
vi.mock('@/components/consult/chat-panel', () => ({ ChatPanel: () => null }));
vi.mock('@/components/consult/join-panel', () => ({ JoinPanel: () => null }));
vi.mock('@/components/notifications/notification-prompt', () => ({ NotificationPrompt: () => null }));
vi.mock('@/components/notifications/campaign-settings', () => ({ CampaignSettings: () => null }));
vi.mock('@/components/consult/payment-status', () => ({ PaymentStatus: () => null, ConfirmingNotice: () => null, CheckingNotice: () => null }));
vi.mock('@/components/consult/waiting-room', () => ({ WaitingRoom: () => null, InCallDelay: () => null }));
vi.mock('@/components/consult/patient-prescription', () => ({ PatientPrescription: () => null }));
vi.mock('@/components/consult/prescription-timeline', () => ({ PrescriptionTimeline: () => null }));
const flowState = vi.hoisted(() => ({ booking: null as BookingView | null }));
vi.mock('@/hooks/use-booking-flow', () => ({
  useBookingFlow: () => ({
    booking: flowState.booking,
    decision: flowState.booking ? { kind: 'result', result: 'confirmed' } : null,
    loading: false, error: null, refetch: vi.fn(), pay: vi.fn(), opening: false, paidHere: false, secondsLeft: 0, announcement: '', payNote: null,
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

const TIMES = { MORNING: '08:00', AFTERNOON: '14:00', NIGHT: '22:00' };
const view = (over: Partial<MedicineReminders> = {}): MedicineReminders => ({
  enabled: false, medicineRemindersOn: true, times: TIMES,
  medicines: [
    { index: 0, title: 'Paracetamol 650 mg', dose: '1 tablet', food: 'After food', course: { slots: ['MORNING', 'NIGHT'], days: 5, first: { day: '2026-12-05', slot: 'NIGHT' }, last: { day: '2026-12-10', slot: 'MORNING' }, refillOn: null } },
    { index: 1, title: 'ORS', dose: '', food: '', course: null },
  ],
  endsOn: '2026-12-10', ended: false, today: '2026-12-05', refill: { daysBefore: 2, minCourseDays: 7 }, ...over,
});
const prefs = (over: Partial<NotificationPreferences> = {}): NotificationPreferences => ({
  medicineRemindersOn: true, times: TIMES, defaults: { MORNING: '08:00', AFTERNOON: '14:00', NIGHT: '21:00' },
  bands: { MORNING: { from: '05:00', to: '11:00' }, AFTERNOON: { from: '12:00', to: '17:00' }, NIGHT: { from: '18:00', to: '22:30' } }, ...over,
});
const HOUR = 3_600_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const completed = (over: Partial<BookingView> = {}): BookingView => ({
  consultationId: 'c1', status: 'COMPLETED', razorpayOrderId: 'order_1', amountPaise: 50000, currency: 'INR', keyId: null,
  holdExpiresAt: later(-HOUR), startsAt: later(-HOUR), endsAt: later(-HOUR / 2), doctorId: 'd1', doctorName: 'Meera',
  specialty: 'General Physician', patientId: 'p1', patientName: 'Asha', paymentCaptured: true, refundPaise: 0, refundStatus: null,
  hasPrescription: true, rxStatus: 'ISSUED', ...over,
} as BookingView);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(router.push).mockClear();
  params.current = {};
  flowState.booking = null;
});
afterEach(async () => cleanup());

describe('Medicine reminders card', () => {
  it('shows each medicine with the person\'s times, turns reminders on and off', async () => {
    vi.spyOn(consult, 'medicineReminders').mockResolvedValue(view());
    const set = vi.spyOn(consult, 'setMedicineReminders').mockImplementation(async (_id, enabled) => view({ enabled }));
    await render(withQuery(<MedicineRemindersCard bookingId="c1" />));
    await settle();
    expect(text()).toContain('Medicine reminders off');
    expect(text()).toContain('Morning and night (8:00 am, 10:00 pm), after food');
    expect(text()).toContain('Night of Sat, 5 Dec to morning of Thu, 10 Dec');
    expect(text()).toContain('No reminders: the prescription has no dose times');
    await tapLabel('Remind me');
    await settle();
    expect(set).toHaveBeenCalledWith('c1', true);
    expect(text()).toContain('Medicine reminders on');
    expect($('medicine-reminders-status')!.textContent).toMatch(/^On until Thu, 10 Dec/);
    await tapLabel('Turn off reminders');
    await settle();
    expect(set).toHaveBeenLastCalledWith('c1', false);
    expect(text()).toContain('Medicine reminders off');
    await tapLabel('Change reminder times');
    expect(router.push).toHaveBeenCalledWith('/account/notifications');
  });

  it('offers no switch on a finished course, and shows the server\'s refusal', async () => {
    vi.spyOn(consult, 'medicineReminders').mockResolvedValue(view({ ended: true }));
    await render(withQuery(<MedicineRemindersCard bookingId="c1" />));
    await settle();
    expect(text()).toContain('This course of medicines has ended.');
    expect(byLabel('Remind me')).toBeNull();
    await cleanup();

    vi.spyOn(consult, 'medicineReminders').mockResolvedValue(view());
    vi.spyOn(consult, 'setMedicineReminders').mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: 'This course of medicines has ended' } } });
    await render(withQuery(<MedicineRemindersCard bookingId="c1" />));
    await settle();
    await tapLabel('Remind me');
    await settle();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('sits on a booking with a prescription (the reminder push opens it with ?medicines=1), not for a pending family member', async () => {
    const get = vi.spyOn(consult, 'medicineReminders').mockResolvedValue(view());
    params.current = { id: 'c1', medicines: '1' };
    flowState.booking = completed();
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('medicine-reminders-card')).not.toBeNull();
    expect(get).toHaveBeenCalledWith('c1');
    await cleanup();

    get.mockClear();
    flowState.booking = completed({ familyAccess: 'pending' });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('medicine-reminders-card')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('says paused when the master switch is off, and keeps its data when a refresh fails', async () => {
    const get = vi.spyOn(consult, 'medicineReminders').mockResolvedValue(view({ enabled: true, medicineRemindersOn: false }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={client}><MedicineRemindersCard bookingId="c1" /></QueryClientProvider>);
    await settle();
    expect(text()).toContain('Medicine reminders paused');
    expect(byLabel('Change reminder times')!.textContent).toBe('Turn medicine reminders back on');
    get.mockRejectedValue(new Error('offline'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['consult', 'medicine-reminders'] });
    });
    await settle();
    expect($('medicine-reminders-card')).not.toBeNull();
    expect(text()).toContain('Paracetamol 650 mg');
  });

  it('stays hidden when the booking has no prescription for reminders (404)', async () => {
    vi.spyOn(consult, 'medicineReminders').mockRejectedValue({ isAxiosError: true, response: { status: 404, data: { error: 'No prescription yet' } } });
    await render(withQuery(<MedicineRemindersCard bookingId="c1" />));
    await settle();
    expect($('medicine-reminders-card')).toBeNull();
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('Profile › Notifications', () => {
  it('moves a dose time in 15-minute steps inside its band, resets, and switches reminders off', async () => {
    vi.spyOn(consult, 'notificationPreferences').mockResolvedValue(prefs());
    const save = vi.spyOn(consult, 'saveNotificationPreferences').mockImplementation(async (body) =>
      prefs({ ...(body.medicineRemindersOn !== undefined ? { medicineRemindersOn: body.medicineRemindersOn } : {}), times: { ...TIMES, ...body.times } }));
    await render(withQuery(<NotificationsScreen />));
    await settle();
    expect(byLabel('night time 10:00 pm')).not.toBeNull();
    await tapLabel('night 15 minutes later');
    await settle();
    expect(save).toHaveBeenCalledWith({ times: { NIGHT: '22:15' } });
    expect(byLabel('night time 10:15 pm')).not.toBeNull();

    await tapLabel('Reset dose times');
    await settle();
    expect(save).toHaveBeenLastCalledWith({ times: { MORNING: '08:00', AFTERNOON: '14:00', NIGHT: '21:00' } });

    // React Native Web draws a Switch around a checkbox input.
    await tap($('medicine-reminders-switch')?.querySelector('input') ?? null, 'switch');
    await settle();
    expect(save).toHaveBeenLastCalledWith({ medicineRemindersOn: false });
  });

  it('lets the times be set while reminders are off', async () => {
    vi.spyOn(consult, 'notificationPreferences').mockResolvedValue(prefs({ medicineRemindersOn: false }));
    const save = vi.spyOn(consult, 'saveNotificationPreferences').mockResolvedValue(prefs({ medicineRemindersOn: false, times: { ...TIMES, MORNING: '07:45' } }));
    await render(withQuery(<NotificationsScreen />));
    await settle();
    await tapLabel('morning 15 minutes earlier');
    await settle();
    expect(save).toHaveBeenCalledWith({ times: { MORNING: '07:45' } });
  });

  it('cannot step past the end of a band', async () => {
    vi.spyOn(consult, 'notificationPreferences').mockResolvedValue(prefs({ times: { ...TIMES, NIGHT: '22:30' } }));
    await render(withQuery(<NotificationsScreen />));
    await settle();
    expect(byLabel('night 15 minutes later')!.getAttribute('aria-disabled')).toBe('true');
    expect(byLabel('night 15 minutes earlier')!.getAttribute('aria-disabled')).not.toBe('true');
  });
});
