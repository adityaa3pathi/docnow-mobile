import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BookScreen from '@/app/consult/book';
import BookingScreen from '@/app/consult/booking/[id]';
import { PrescriptionPad } from '@/components/doctor/prescription-pad';
import { account } from '@/lib/account/api';
import { consult, doctor as doctorApi, people, type Person } from '@/lib/consult/api';
import type { BookingFollowUp, BookingView, ConsultNote, Prescription } from '@/lib/consult/types';
import { addDays, formatFollowUpDay, istToday } from '@/lib/consult/followUp';
import { draftKey, serializeDraft, emptyDraft } from '@/lib/consult/prescriptionPad';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { FollowUpCard } from './follow-up-card';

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

describe('Follow-up card for the patient', () => {
  it('shows the day and note, and books with the same doctor for the same person', async () => {
    await render(<FollowUpCard followUp={open} doctorId="d1" doctorName="Meera" patientId="p-mum" canBook />);
    expect(text()).toContain(`Follow-up on ${formatFollowUpDay(IN_TWO_WEEKS)}`);
    expect(text()).toContain('Review sugar readings');
    expect(text()).toContain('Dr. Meera asked to see you again. We will remind you the day before.');
    await tapLabel('Book a follow-up with Dr. Meera');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/consult/doctor/[id]', params: { id: 'd1', patientId: 'p-mum' } });
  });

  it('links to the next visit once it is booked', async () => {
    const booked = { ...open, booked: { consultationId: 'c2', startsAt: '2026-12-16T05:00:00Z' } };
    await render(<FollowUpCard followUp={booked} doctorId="d1" doctorName="Meera" patientId="p-mum" canBook />);
    expect(text()).toContain('Booked for');
    expect(byLabel('Book a follow-up with Dr. Meera')).toBeNull();
    await tapLabel('See the follow-up booking');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/consult/booking/[id]', params: { id: 'c2' } });
  });

  it('promises no reminder once the day has passed, nor for old "in N days" notes', async () => {
    const past = addDays(istToday(), -3);
    await render(<FollowUpCard followUp={{ ...open, on: past }} doctorId="d1" doctorName="Meera" patientId="p-mum" canBook />);
    expect(text()).toContain(`Follow-up was due on ${formatFollowUpDay(past)}`);
    expect(text()).toContain('You can still book it.');
    expect(text()).not.toContain('remind you');
    await cleanup();
    await render(<FollowUpCard followUp={{ on: null, days: 7, note: null, booked: null }} doctorId="d1" doctorName="Meera" patientId="p-mum" canBook />);
    expect(text()).toContain('Follow-up advised in 7 days');
    expect(text()).not.toContain('remind you');
  });

  it('tells the family member that the booker books it, and reads old "in N days" notes', async () => {
    await render(<FollowUpCard followUp={{ on: null, days: 7, note: null, booked: null }} doctorId="d1" doctorName="Meera" patientId="p-mum" canBook={false} />);
    expect(text()).toContain('Follow-up advised in 7 days');
    expect(text()).toContain('Your family member who booked this visit can book the follow-up.');
    expect(byLabel('Book a follow-up with Dr. Meera')).toBeNull();
  });

  it('sits on the completed booking (the reminder link opens it with ?followup=1)', async () => {
    params.current = { id: 'c1', followup: '1' };
    flowState.booking = completed();
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('follow-up-card')).not.toBeNull();
  });

  it('is hidden from a family member who has not accepted the booking yet', async () => {
    params.current = { id: 'c1' };
    flowState.booking = completed({ familyAccess: 'pending' });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('follow-up-card')).toBeNull();
  });
});

describe('Booking the follow-up keeps the person', () => {
  const SELF: Person = { id: 'p-self', name: 'Asha', relation: 'Self', age: 34, gender: 'Female', allergies: [], allergiesConfirmedAt: '2026-11-29T10:00:00Z' };
  const MUM: Person = { ...SELF, id: 'p-mum', name: 'Mum', relation: 'Mother', age: 60, phone: '9876500000', preferredLanguage: 'hi' };

  it('picks the person the follow-up is for, not the first in the list', async () => {
    params.current = { doctorId: 'd1', slotId: 's1', patientId: 'p-mum' };
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(people, 'list').mockResolvedValue([SELF, MUM]);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([{ id: 's1', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z' }] as never);
    vi.spyOn(consult, 'promos').mockResolvedValue([]);
    vi.spyOn(account, 'wallet').mockResolvedValue({ balance: 0, transactions: [] } as never);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(byLabel('Pay ₹500')).not.toBeNull());
    await flush();
    // The family intake shows for the person picked: Mum, though Asha is first in the list.
    expect(text()).toContain('About Mum');
  });
});

describe('Follow-up on the doctor pad', () => {
  const range = { min: '2026-12-03', max: '2027-12-02' };
  const issued = { id: 'rx1', version: 1 } as Prescription;
  const note = (over: Partial<ConsultNote> = {}): ConsultNote => ({
    complaints: null, findings: null, diagnosis: 'Type 2 diabetes', advice: 'Walk daily', followUpDays: null, updatedAt: '2026-12-02T05:00:00Z', ...over,
  });

  beforeEach(() => {
    // Confirm "Issue prescription?" straight away.
    vi.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === 'Issue')?.onPress?.());
  });

  async function openPad(initialNote: ConsultNote) {
    await render(withQuery(
      <PrescriptionPad consultationId="c1" initialNote={initialNote} followUpRange={range} completeOnIssue={false} onIssued={vi.fn()} />,
    ));
    await settle();
  }

  it('sets a day with a quick pick, moves it a day, and saves it with the notes on issue', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await openPad(note());
    expect(text()).toContain('Pick when you want to see the patient again');

    await tap($('followup-14'), '2 weeks');
    expect($('followup-day')?.textContent).toBe('Wed, 16 Dec 2026');
    await tapLabel('One day later');
    expect($('followup-day')?.textContent).toBe('Thu, 17 Dec 2026');
    await typeInto(byLabel('What the follow-up is for'), '  Review sugar readings ');

    await tapLabel('Issue Prescription');
    await flush();
    expect(save).toHaveBeenCalledWith('c1', expect.objectContaining({ followUpOn: '2026-12-17', followUpNote: 'Review sugar readings' }));
  });

  it('stops at the first allowed day', async () => {
    await openPad(note());
    await tap($('followup-7'), '1 week');
    for (let i = 0; i < 8; i++) {
      const earlier = byLabel('One day earlier');
      if (earlier?.getAttribute('aria-disabled') === 'true') break;
      await tap(earlier, 'earlier');
    }
    expect($('followup-day')?.textContent).toBe('Thu, 3 Dec 2026');
    expect(byLabel('One day earlier')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('removing a day saved before clears it on the server; no day and none saved leaves it alone', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await openPad(note({ followUpOn: '2026-12-16', followUpNote: 'Review sugar readings' }));
    expect($('followup-day')?.textContent).toBe('Wed, 16 Dec 2026');
    await tapLabel('Remove the follow-up');
    await tapLabel('Issue Prescription');
    await flush();
    expect(save).toHaveBeenLastCalledWith('c1', expect.objectContaining({ followUpOn: null, followUpNote: null }));

    await cleanup();
    save.mockClear();
    await openPad(note({ followUpDays: 7 }));
    await tapLabel('Issue Prescription');
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).not.toHaveProperty('followUpOn');
  });

  it('refuses a day picked on this phone that has passed (an old draft), and says why', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes');
    await AsyncStorage.setItem(draftKey('c1'), serializeDraft({ ...emptyDraft(), diagnosis: 'Type 2 diabetes', advice: 'Walk daily', followUpOn: '2026-12-01' }));
    await openPad(note());
    await tapLabel('Issue Prescription');
    await flush();
    expect(text()).toContain('The follow-up date has passed. Pick a new one.');
    expect(save).not.toHaveBeenCalled();
  });

  it('issues with an unchanged saved day that has since passed, without sending it again', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await openPad(note({ followUpOn: '2026-12-01', followUpNote: 'Review' }));
    await tapLabel('Issue Prescription');
    await flush();
    expect(text()).not.toContain('has passed');
    expect(save.mock.calls[0]![1]).not.toHaveProperty('followUpOn');
    expect(save.mock.calls[0]![1]).not.toHaveProperty('followUpNote');
  });

  it('after an issue that saved the notes but failed, removing the day still clears it on the server', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    vi.spyOn(doctorApi, 'issuePrescription').mockRejectedValueOnce({ isAxiosError: true }).mockResolvedValue(issued);
    await openPad(note());
    await tap($('followup-7'), '1 week');
    await tapLabel('Issue Prescription');
    await flush();
    expect(save).toHaveBeenLastCalledWith('c1', expect.objectContaining({ followUpOn: '2026-12-09' }));
    await tapLabel('Remove the follow-up');
    await tapLabel('Issue Prescription');
    await flush();
    expect(save).toHaveBeenLastCalledWith('c1', expect.objectContaining({ followUpOn: null, followUpNote: null }));
  });

  it('a restored phone draft without a day keeps the day saved on the server (set on the website)', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await AsyncStorage.setItem(draftKey('c1'), serializeDraft({ ...emptyDraft(), diagnosis: 'Type 2 diabetes', advice: 'Walk daily' }));
    await openPad(note({ followUpOn: '2026-12-16', followUpNote: 'Review' }));
    expect(text()).toContain('Restored your unsent draft');
    expect($('followup-day')?.textContent).toBe('Wed, 16 Dec 2026');
    await tapLabel('Issue Prescription');
    await flush();
    expect(save.mock.calls[0]![1]).not.toHaveProperty('followUpOn');
  });

  it('shows and sends no follow-up on a server that does not support it', async () => {
    const save = vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await render(withQuery(
      <PrescriptionPad consultationId="c1" initialNote={note({ followUpOn: '2026-12-16' })} completeOnIssue={false} onIssued={vi.fn()} />,
    ));
    await settle();
    expect($('followup-7')).toBeNull();
    await tapLabel('Issue Prescription');
    await flush();
    expect(save.mock.calls[0]![1]).not.toHaveProperty('followUpOn');
  });
});

describe('Saved medicine sets on the doctor pad', () => {
  const issued = { id: 'rx1', version: 1 } as Prescription;
  const note = (): ConsultNote => ({ complaints: null, findings: null, diagnosis: 'Hypertension', advice: null, followUpDays: null, updatedAt: '2026-12-02T05:00:00Z' });
  const med = (name: string, strength: string, more: object = {}) => ({ name, strength, dose: '', frequency: '', doseTimes: ['MORNING' as const], foodTiming: 'AFTER_FOOD' as const, durationDays: 30, duration: '', instructions: '', ...more });
  const BP = { id: 's1', name: 'BP', medicines: [med('Telmisartan', '40 mg'), med('Amlodipine', '5 mg', { doseTimes: ['NIGHT'] })], updatedAt: '' };

  beforeEach(() => {
    vi.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === 'Issue')?.onPress?.());
    vi.spyOn(doctorApi, 'medicineSets').mockResolvedValue({ sets: [BP], max: 50 });
  });

  async function openPad() {
    await render(withQuery(<PrescriptionPad consultationId="c1" initialNote={note()} completeOnIssue={false} onIssued={vi.fn()} />));
    await settle();
  }

  it('adds every medicine of a set in one tap and issues them with their timings', async () => {
    vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    const issue = vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await openPad();
    await tapLabel('Add set BP: Telmisartan, Amlodipine');
    expect(text()).toContain('Added 2 from "BP"');
    await tapLabel('Add set BP: Telmisartan, Amlodipine');
    expect(text()).toContain('Already on the list: Telmisartan, Amlodipine.');

    await tapLabel('Issue Prescription');
    await flush();
    const body = issue.mock.calls[0]![1] as { medicines: { name: string; doseTimes: string[]; durationDays: number | null; foodTiming: string | null }[] };
    expect(body.medicines.map((m) => [m.name, m.doseTimes, m.durationDays, m.foodTiming])).toEqual([
      ['Telmisartan', ['MORNING'], 30, 'AFTER_FOOD'],
      ['Amlodipine', ['NIGHT'], 30, 'AFTER_FOOD'],
    ]);
  });

  it('saves the medicines on the pad as a named set', async () => {
    const save = vi.spyOn(doctorApi, 'saveMedicineSet').mockImplementation(async (b) => ({ id: 's2', updatedAt: '', ...b }));
    await openPad();
    await tapLabel('Add set BP: Telmisartan, Amlodipine');
    await tapLabel('Save these medicines as a set');
    await typeInto(byLabel('Set name'), 'BP strong');
    await tapLabel('Save set');
    await flush();
    expect(save).toHaveBeenCalledWith({ name: 'BP strong', medicines: [expect.objectContaining({ name: 'Telmisartan', strength: '40 mg' }), expect.objectContaining({ name: 'Amlodipine' })] });
    expect(text()).toContain('Saved "BP strong" with 2 medicines.');
  });

  it('issues one medicine with a second salt to choose from', async () => {
    vi.spyOn(doctorApi, 'saveNotes').mockResolvedValue(note());
    const issue = vi.spyOn(doctorApi, 'issuePrescription').mockResolvedValue(issued);
    await openPad();
    await typeInto(byLabel('Medicine name'), 'Telmisartan');
    await tapLabel('Add another salt as an either/or');
    await typeInto(byLabel('Other salt name'), 'Olmesartan');
    await typeInto(byLabel('Other salt strength'), '20 mg');
    await tapLabel('+ Add medicine');
    expect(text()).toContain('Telmisartan OR Olmesartan 20 mg');
    await tapLabel('Issue Prescription');
    await flush();
    expect(issue.mock.calls[0]![1].medicines[0]).toMatchObject({ name: 'Telmisartan', alternative: { name: 'Olmesartan', strength: '20 mg' } });
  });
});
