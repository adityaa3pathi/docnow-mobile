import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BookingScreen from '@/app/consult/booking/[id]';
import DoctorConsultationScreen from '@/app/doctor/consultations/[id]';
import { consult, doctor as doctorApi } from '@/lib/consult/api';
import type { ChatApi, ChatMessage, ChatThread } from '@/lib/consult/chat';
import type { BookingView, DoctorConsultationRecord } from '@/lib/consult/types';
import { advanceSeconds, cleanup, flush, render, waitFor } from '@/test-utils/render';
import { ChatPanel } from './chat-panel';

vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({ id: 'c1' }),
  Stack: { Screen: () => null },
}));
let uuid = 0;
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++uuid}` }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
// The screens' other parts are not under test here.
const room = vi.hoisted(() => ({ chat: undefined as unknown }));
vi.mock('@/components/consult/call-room-view', () => ({
  CallRoomView: (props: { chat?: unknown }) => {
    room.chat = props.chat;
    return null;
  },
}));
vi.mock('@/components/consult/join-panel', () => ({ JoinPanel: () => null }));
vi.mock('@/components/notifications/notification-prompt', () => ({ NotificationPrompt: () => null }));
vi.mock('@/components/consult/payment-status', () => ({ PaymentStatus: () => null, ConfirmingNotice: () => null, CheckingNotice: () => null }));
vi.mock('@/components/consult/waiting-room', () => ({ WaitingRoom: () => null, InCallDelay: () => null }));
vi.mock('@/components/consult/patient-prescription', () => ({ PatientPrescription: () => null }));
vi.mock('@/components/consult/prescription-timeline', () => ({ PrescriptionTimeline: () => null }));
vi.mock('@/components/doctor/shared-record-panel', () => ({ SharedRecordPanel: () => null }));
vi.mock('@/components/doctor/prescription-pad', () => ({ PrescriptionPad: () => null }));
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

const msg = (seq: number, body: string, mine = false): ChatMessage => ({
  id: `id-${seq}`, seq, from: mine ? 'PATIENT' : 'DOCTOR', name: mine ? 'Asha' : 'Dr Rao', mine, body, sentAt: '2026-11-24T10:00:00Z',
});
const thread = (messages: ChatMessage[], open = true, hasMore = false): ChatThread => ({ open, maxChars: 1000, hasMore, messages });
const axiosError = (status: number, error: string) => ({ isAxiosError: true, response: { status, data: { error } } });

const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null, what = '') {
  if (!el) throw new Error(`Element not found ${what}`);
  await act(async () => el.click());
}
async function type(value: string) {
  const el = document.querySelector<HTMLTextAreaElement>('[data-testid="chat-input"]');
  if (!el) throw new Error('No chat input');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** The first read runs on a timer; React Query hands results over on one too. */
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

beforeEach(() => {
  vi.restoreAllMocks();
  room.chat = undefined;
});
afterEach(async () => {
  await cleanup();
  vi.useRealTimers();
});

describe('ChatPanel', () => {
  it('shows the thread and polls every 3 s with the last seq as cursor', async () => {
    vi.useFakeTimers();
    const read = vi.fn<ChatApi['read']>()
      .mockResolvedValueOnce(thread([msg(1, 'Any cough?')]))
      .mockResolvedValue(thread([msg(1, 'Any cough?'), msg(2, 'And fever?')]));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live />);
    await advanceSeconds(1);
    expect(text()).toContain('Any cough?');
    expect(read).toHaveBeenCalledTimes(1);
    await advanceSeconds(3);
    expect(read).toHaveBeenLastCalledWith(1);
    // The overlapping page brings seq 1 again; it shows once.
    expect(text().match(/Any cough\?/g)).toHaveLength(1);
    expect(text()).toContain('And fever?');
  });

  it('sends, and a failed send retries with the same client id', async () => {
    const send = vi.fn<ChatApi['send']>().mockRejectedValueOnce(axiosError(500, 'Server busy')).mockResolvedValue(msg(3, 'I have a fever', true));
    await render(<ChatPanel api={{ read: vi.fn().mockResolvedValue(thread([])), send }} live={false} />);
    await settle();
    expect(text()).toContain('No messages yet');
    await type('  I have a fever  ');
    await tap($('chat-send'), 'send');
    await flush();
    expect(text()).toContain('Not sent.');
    expect(text()).toContain('Server busy');
    await tap($('chat-retry'), 'retry');
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]).toEqual(['I have a fever', expect.stringMatching(/^c_uuid-\d+$/)]);
    expect(send.mock.calls[1][1]).toBe(send.mock.calls[0][1]);
    expect($('chat-msg-3')?.textContent).toContain('I have a fever');
    expect(text()).not.toContain('Not sent.');
    expect((document.querySelector('[data-testid="chat-input"]') as HTMLTextAreaElement).value).toBe('');
  });

  it('does not send an empty or too-long message', async () => {
    const send = vi.fn<ChatApi['send']>();
    await render(<ChatPanel api={{ read: vi.fn().mockResolvedValue({ ...thread([]), maxChars: 10 }), send }} live={false} />);
    await settle();
    await type('   ');
    await tap($('chat-send'));
    await type('x'.repeat(11));
    expect(text()).toContain('0 characters left');
    await tap($('chat-send'));
    expect(send).not.toHaveBeenCalled();
  });

  it('reads every page of a long thread, not just the first', async () => {
    const read = vi.fn<ChatApi['read']>()
      .mockResolvedValueOnce(thread([msg(1, 'first page')], false, true))
      .mockResolvedValueOnce(thread([msg(2, 'second page')], false, false));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live={false} />);
    await settle();
    expect(read.mock.calls.map((c) => c[0])).toEqual([0, 1]);
    expect(text()).toContain('second page');
  });

  it('stops polling once the server says the chat is closed, and on an expired link', async () => {
    vi.useFakeTimers();
    const read = vi.fn<ChatApi['read']>().mockResolvedValue(thread([msg(1, 'bye')], false));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live />);
    await advanceSeconds(10);
    expect(read).toHaveBeenCalledTimes(1);
    expect($('chat-input')).toBeNull();
    expect(text()).toContain('This chat is closed');
    await cleanup();

    const gone = vi.fn<ChatApi['read']>().mockRejectedValue(axiosError(410, 'This consultation link has expired'));
    await render(<ChatPanel api={{ read: gone, send: vi.fn() }} live />);
    await advanceSeconds(10);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(text()).toContain('This consultation link has expired');
  });

  it('keeps polling after a passing network error', async () => {
    vi.useFakeTimers();
    const read = vi.fn<ChatApi['read']>().mockRejectedValueOnce(axiosError(500, 'Oops')).mockResolvedValue(thread([msg(1, 'back')]));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live />);
    await advanceSeconds(1);
    expect(text()).toContain('Oops');
    await advanceSeconds(3);
    expect(text()).toContain('back');
    expect(text()).not.toContain('Oops');
  });

  it('is hidden when closed and empty', async () => {
    await render(<ChatPanel api={{ read: vi.fn().mockResolvedValue(thread([], false)), send: vi.fn() }} live={false} hideWhenEmpty />);
    await settle();
    expect($('chat-panel')).toBeNull();
  });

  it('reports new messages from the other side after the first read only', async () => {
    vi.useFakeTimers();
    const onIncoming = vi.fn();
    const read = vi.fn<ChatApi['read']>()
      .mockResolvedValueOnce(thread([msg(1, 'old')]))
      .mockResolvedValueOnce(thread([msg(2, 'mine', true)]))
      .mockResolvedValue(thread([msg(3, 'new one'), msg(4, 'another')]));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live onIncoming={onIncoming} />);
    await advanceSeconds(4);
    expect(onIncoming).not.toHaveBeenCalled();
    await advanceSeconds(3);
    expect(onIncoming).toHaveBeenCalledWith(2);
  });

  it('does not count history as new when the first read failed', async () => {
    vi.useFakeTimers();
    const onIncoming = vi.fn();
    const read = vi.fn<ChatApi['read']>()
      .mockRejectedValueOnce(axiosError(500, 'Timeout'))
      .mockResolvedValueOnce(thread([msg(1, 'old'), msg(2, 'older')]))
      .mockResolvedValue(thread([msg(3, 'new')]));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live onIncoming={onIncoming} />);
    await advanceSeconds(4);
    expect(text()).toContain('older');
    expect(onIncoming).not.toHaveBeenCalled();
    await advanceSeconds(3);
    expect(onIncoming).toHaveBeenCalledWith(1);
  });

  it('drops the "Not sent" copy when a read shows the server saved it after all', async () => {
    const read = vi.fn<ChatApi['read']>().mockResolvedValueOnce(thread([])).mockResolvedValue(thread([msg(5, 'BP is 140/90', true)], false));
    const send = vi.fn<ChatApi['send']>().mockRejectedValue({ isAxiosError: true, code: 'ECONNABORTED' });
    await render(<ChatPanel api={{ read, send }} live={false} />);
    await settle();
    await type('BP is 140/90');
    await tap($('chat-send'));
    await settle();
    expect(text().match(/BP is 140\/90/g)).toHaveLength(1);
    expect(text()).not.toContain('Not sent.');
    expect(text()).toContain('This chat is closed');
  });

  it('shows no loading card where an empty chat would be hidden', async () => {
    const read = vi.fn<ChatApi['read']>().mockReturnValue(new Promise(() => {}));
    await render(<ChatPanel api={{ read, send: vi.fn() }} live hideWhenEmpty />);
    await settle();
    expect(byLabel('Chat')).toBeNull();
    expect(text()).toBe('');
  });

  it('speaks Hindi with larger text for the family link', async () => {
    await render(<ChatPanel api={{ read: vi.fn().mockResolvedValue(thread([msg(1, 'नमस्ते', true)])), send: vi.fn() }} live language="hi" senior />);
    await settle();
    expect(text()).toContain('आप');
    expect(byLabel('भेजें')).not.toBeNull();
  });
});

describe('Chat in the call (Expo Go fallback room)', () => {
  it('shows the chat inside the call, in the family member\'s language', async () => {
    const { CallRoomView: RealRoom } = await vi.importActual<typeof import('./call-room-view')>('./call-room-view');
    const read = vi.fn<ChatApi['read']>().mockResolvedValue(thread([msg(1, 'Hello')]));
    await render(<RealRoom visible url="" token="" role="caretaker" onLeave={vi.fn()} chat={{ read, send: vi.fn() }} chatLanguage="hi" senior />);
    await settle();
    expect(text()).toContain('Hello');
    expect(byLabel('भेजें')).not.toBeNull();
  });
});

const DAY = 86_400_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
function booking(over: Partial<BookingView> = {}): BookingView {
  return {
    consultationId: 'c1', status: 'COMPLETED', razorpayOrderId: 'order_1', amountPaise: 50000, currency: 'INR', keyId: null,
    holdExpiresAt: later(-DAY), startsAt: later(-DAY), endsAt: later(-DAY + 15 * 60_000), doctorId: 'd1', doctorName: 'Meera',
    specialty: 'General Physician', patientId: 'p1', patientName: 'Asha', paymentCaptured: true, refundPaise: 0, refundStatus: null,
    ...over,
  } as BookingView;
}

describe('Booking screen chat', () => {
  it('shows the read-only transcript after the visit, and passes the chat into the call', async () => {
    flowState.booking = booking();
    const read = vi.fn<ChatApi['read']>().mockResolvedValue(thread([msg(1, 'Take rest'), msg(2, 'Thank you', true)], false));
    vi.spyOn(consult, 'chat').mockReturnValue({ read, send: vi.fn() });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect(text()).toContain('Take rest');
    expect(text()).toContain('This chat is closed');
    expect($('chat-input')).toBeNull();
    expect(room.chat).toBeDefined();
  });

  it('reads nothing before anyone has joined', async () => {
    flowState.booking = booking({ status: 'CONFIRMED', startsAt: later(DAY), endsAt: later(DAY + 15 * 60_000) });
    const read = vi.fn<ChatApi['read']>();
    vi.spyOn(consult, 'chat').mockReturnValue({ read, send: vi.fn() });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect(read).not.toHaveBeenCalled();
    expect($('chat-panel')).toBeNull();
  });

  it('lets the patient write while waiting for the doctor', async () => {
    flowState.booking = booking({ status: 'WAITING', startsAt: later(60_000), endsAt: later(16 * 60_000) });
    vi.spyOn(consult, 'chat').mockReturnValue({ read: vi.fn().mockResolvedValue(thread([])), send: vi.fn() });
    await render(withQuery(<BookingScreen />));
    await settle();
    expect($('chat-input')).not.toBeNull();
  });
});

function record(over: Partial<DoctorConsultationRecord> = {}): DoctorConsultationRecord {
  return {
    id: 'c1', status: 'COMPLETED', type: 'VIDEO', startsAt: later(-DAY), patientJoinedAt: later(-DAY), doctorJoinedAt: later(-DAY),
    slot: { endsAt: later(-DAY + 15 * 60_000) }, patient: { name: 'Asha', age: 34, gender: 'Female', allergies: [], allergiesConfirmedAt: later(-DAY) },
    note: null, prescription: null, previousVersions: [],
    ...over,
  };
}

describe('Doctor screen chat', () => {
  it('asks for no chat before anyone has joined', async () => {
    vi.spyOn(doctorApi, 'consultation').mockResolvedValue(record({ status: 'CONFIRMED', patientJoinedAt: null, doctorJoinedAt: null, startsAt: later(DAY), slot: { endsAt: later(DAY + 15 * 60_000) } }));
    const read = vi.fn<ChatApi['read']>();
    vi.spyOn(doctorApi, 'chat').mockReturnValue({ read, send: vi.fn() });
    await render(withQuery(<DoctorConsultationScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('Asha'));
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps the transcript on the doctor\'s record after the visit', async () => {
    vi.spyOn(doctorApi, 'consultation').mockResolvedValue(record());
    const read = vi.fn<ChatApi['read']>().mockResolvedValue(thread([msg(1, 'I have a cough', true)], false));
    vi.spyOn(doctorApi, 'chat').mockReturnValue({ read, send: vi.fn() });
    await render(withQuery(<DoctorConsultationScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('I have a cough'));
    expect($('chat-input')).toBeNull();
    expect(room.chat).toBeDefined();
  });
});
