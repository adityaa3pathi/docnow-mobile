import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { act, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MedicalRecordsScreen from '@/app/account/records';
import BookScreen from '@/app/consult/book';
import DoctorPatientsScreen from '@/app/doctor/patients';
import { SharedRecordPanel } from '@/components/doctor/shared-record-panel';
import { account } from '@/lib/account/api';
import { consult, doctor, people, records, type Person } from '@/lib/consult/api';
import type { CreateBookingResponse, PatientDocument, RecordSharing, SharedRecord } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { RecordSharingCard } from './record-sharing-card';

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
    },
  };
});
let uuid = 0;
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++uuid}` }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: vi.fn(async () => ({ granted: true, canAskAgain: true })),
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true, canAskAgain: true })),
  launchImageLibraryAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
}));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn(async () => ({ type: 'dismiss' })) }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));

const SELF: Person = { id: 'p-self', name: 'Asha', relation: 'Self', age: 34, gender: 'Female', allergies: [], allergiesConfirmedAt: '2026-11-29T10:00:00Z' };
const MOM: Person = { id: 'p-mom', name: 'Meena', relation: 'Parent', age: 62, gender: 'Female', allergies: [], allergiesConfirmedAt: '2026-11-29T10:00:00Z', phone: '9876500000' };

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null) {
  if (!el) throw new Error('Element not found');
  await act(async () => el.click());
}
const tapLabel = (label: string) => tap(byLabel(label));
async function type(id: string, value: string) {
  const el = document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`No input "${id}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** React Query hands results over on a timer. */
async function settle(ms = 0) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
  await flush();
}
function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const doc = (id: string, patientId: string, over: Partial<PatientDocument> = {}): PatientDocument => ({
  id, patientId, name: `${id}.jpg`, mimeType: 'image/jpeg', sizeBytes: 300 * 1024, uploadedAt: '2026-11-20T05:00:00Z', url: `https://s3.test/${id}`, ...over,
});
const sharing = (over: Partial<RecordSharing> = {}): RecordSharing => ({
  shared: false, sharedAt: null, until: '2026-12-08T06:30:00.000Z', canShare: true, lastViewedAt: null, version: 'record-share-v2', ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(WebBrowser.openBrowserAsync).mockClear();
  (AsyncStorage as unknown as { clear: () => void }).clear();
});
afterEach(async () => cleanup());

describe('Review and pay: share the health record', () => {
  beforeEach(() => {
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([{ id: 's1', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z' }] as never);
    vi.spyOn(consult, 'promos').mockResolvedValue([]);
    vi.spyOn(account, 'wallet').mockResolvedValue({ balance: 0, transactions: [] } as never);
  });
  const created = { consultationId: 'c1', status: 'PENDING_PAYMENT', razorpayOrderId: 'o1', amountPaise: 50000, feePaise: 50000, currency: 'INR', keyId: 'k', holdExpiresAt: '2099-01-01T04:10:00Z' } as CreateBookingResponse;

  it('is unticked by default and the booking says so; a tick sends the yes', async () => {
    vi.spyOn(people, 'list').mockResolvedValue([SELF]);
    const create = vi.spyOn(consult, 'createBooking').mockResolvedValue(created);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('share-record-toggle')).not.toBeNull());

    const toggle = $('share-record-toggle')!;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.textContent).toContain('Share my health record with the doctor');
    expect(toggle.textContent).toContain('Let Dr Rao see my DocNow health record');

    await tap(toggle);
    expect($('share-record-toggle')!.getAttribute('aria-checked')).toBe('true');
    await tapLabel('Pay ₹500');
    await flush();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ patientId: 'p-self', shareRecord: true }));
  });

  it("never carries one person's yes over to another", async () => {
    vi.spyOn(people, 'list').mockResolvedValue([SELF, MOM]);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect($('share-record-toggle')).not.toBeNull());

    await tap($('share-record-toggle'));
    await tapLabel('Meena, Parent, 62 years');
    expect($('share-record-toggle')!.getAttribute('aria-checked')).toBe('false');
    expect($('share-record-toggle')!.textContent).toContain("Share Meena's health record with the doctor");
    // Back to Asha: her own answer is still there.
    await tapLabel('Asha, Me, 34 years');
    expect($('share-record-toggle')!.getAttribute('aria-checked')).toBe('true');
  });
});

describe('booking page: sharing card', () => {
  // The sample window ends on 8 Dec; read the card as of 1 Dec so it stays live whatever today is.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says sharing has ended once the window passes, with no "Stop sharing"', async () => {
    vi.setSystemTime(new Date('2026-12-09T00:00:00Z'));
    await render(<RecordSharingCard bookingId="c1" doctorName="Rao" patientName="Asha" sharing={sharing({ shared: true, canShare: false })} />);
    expect(text()).toContain('Health record sharing ended');
    expect($('record-sharing-status')!.textContent).toBe(
      "Dr. Rao could see Asha's DocNow lab reports, past consultations, medical files and vitals until Tue, 8 Dec. That access has ended.",
    );
    expect(text()).not.toContain('Stop sharing');
    expect(text()).not.toContain('I agree, share it');
  });

  it('offers to share again when a lapsed share can be switched back on', async () => {
    vi.setSystemTime(new Date('2026-12-09T00:00:00Z'));
    await render(<RecordSharingCard bookingId="c1" doctorName="Rao" patientName="Asha" sharing={sharing({ shared: true, canShare: true })} />);
    expect(text()).toContain('Health record sharing ended');
    expect(text()).not.toContain('Stop sharing');
    expect(byLabel('I agree, share it')).not.toBeNull();
  });

  it('switches sharing on with the wording, then off', async () => {
    const set = vi.spyOn(consult, 'setRecordSharing')
      .mockResolvedValueOnce(sharing({ shared: true, sharedAt: '2026-11-30T05:00:00Z' }))
      .mockResolvedValueOnce(sharing());
    const changed = vi.fn();
    await render(<RecordSharingCard bookingId="c1" doctorName="Rao" patientName="Asha" sharing={sharing()} onChanged={changed} />);

    expect(text()).toContain('Health record not shared');
    expect(text()).toContain('Dr. Rao sees only the details on this booking.');
    await tapLabel('I agree, share it');
    await flush();
    expect(set).toHaveBeenLastCalledWith('c1', true);
    expect(text()).toContain('Health record shared with the doctor');
    expect($('record-sharing-status')!.textContent).toBe("Dr. Rao can see Asha's DocNow lab reports, past consultations, medical files and vitals until Tue, 8 Dec.");
    expect(changed).toHaveBeenCalledTimes(1);

    await tapLabel('Stop sharing');
    await flush();
    expect(set).toHaveBeenLastCalledWith('c1', false);
    expect(text()).toContain('Health record not shared');
  });

  it("shows the server's refusal and when the doctor last looked", async () => {
    vi.spyOn(consult, 'setRecordSharing').mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: 'This booking has ended, so its sharing cannot be switched on' } } });
    await render(<RecordSharingCard bookingId="c1" doctorName="Dr Rao" patientName="Asha" sharing={sharing({ lastViewedAt: '2026-11-30T06:00:00Z' })} />);
    expect(text()).toContain('Last opened by the doctor');
    await tapLabel('I agree, share it');
    await flush();
    expect(text()).toContain('This booking has ended, so its sharing cannot be switched on');
  });

  it("says 'my' on the account holder's own booking, the name on a family one", async () => {
    await render(<RecordSharingCard bookingId="c1" doctorName="Rao" patientName="Asha" sharing={sharing()} />);
    expect(text()).toContain('Let Dr. Rao see my DocNow health record');
    await cleanup();
    await render(<RecordSharingCard bookingId="c1" doctorName="Rao" patientName="Meena" forName="Meena" sharing={sharing()} />);
    expect(text()).toContain("Let Dr. Rao see Meena's DocNow health record");
  });

  it('is not shown when it can not be switched on', async () => {
    await render(<RecordSharingCard bookingId="c1" doctorName="Dr Rao" patientName="Asha" sharing={sharing({ canShare: false })} />);
    expect($('record-sharing-card')).toBeNull();
  });
});

describe('Profile › Medical records', () => {
  beforeEach(() => {
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(people, 'list').mockResolvedValue([SELF, MOM]);
  });

  it("lists each person's files and opens one in the in-app browser", async () => {
    vi.spyOn(records, 'list').mockImplementation(async (id) => ({ documents: id === 'p-self' ? [doc('a', 'p-self')] : [doc('m', 'p-mom', { name: 'discharge.pdf', mimeType: 'application/pdf' })], max: 50 }));
    await render(withQuery(<MedicalRecordsScreen />));
    await settle();
    await waitFor(() => expect($('record-a')).not.toBeNull());
    expect(text()).toContain('1 of 50 files');

    // Opens a freshly signed link, not the one read when the screen opened.
    vi.mocked(records.list).mockImplementationOnce(async () => ({ documents: [doc('a', 'p-self', { url: 'https://s3.test/a?fresh' })], max: 50 }));
    await tapLabel('View a.jpg');
    await flush();
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://s3.test/a?fresh');

    await tapLabel('Meena, Parent');
    await settle();
    await waitFor(() => expect($('record-m')).not.toBeNull());
    expect($('record-a')).toBeNull();
  });

  it('an upload that finishes after a switch lands with its own person', async () => {
    // The server's own lists: an upload is there once it has finished.
    const server: Record<string, PatientDocument[]> = { 'p-self': [], 'p-mom': [doc('m', 'p-mom')] };
    vi.spyOn(records, 'list').mockImplementation(async (id) => ({ documents: [...server[id]!], max: 50 }));
    const pending = deferred<PatientDocument>();
    const upload = vi.spyOn(records, 'upload').mockImplementation(() => pending.promise.then((d) => { server[d.patientId]!.unshift(d); return d; }));
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///scan.jpg', fileName: 'scan.jpg', mimeType: 'image/jpeg', fileSize: 1000 }] } as never);
    await render(withQuery(<MedicalRecordsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('No files yet for you'));

    await tapLabel('Add from gallery');
    await flush();
    expect(upload).toHaveBeenCalledWith('p-self', { uri: 'file:///scan.jpg', name: 'scan.jpg', mimeType: 'image/jpeg' });
    // The system photo picker needs no permission, so none is asked for.
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();

    await tapLabel('Meena, Parent');
    await settle();
    await act(async () => pending.resolve(doc('new', 'p-self')));
    await settle();
    expect($('record-new')).toBeNull();
    expect($('record-m')).not.toBeNull();

    await tapLabel('Asha (you)');
    await settle();
    expect($('record-new')).not.toBeNull();
  });

  it('refuses photos over 10 MB without sending them', async () => {
    vi.spyOn(records, 'list').mockResolvedValue({ documents: [], max: 50 });
    const upload = vi.spyOn(records, 'upload');
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///big.jpg', fileName: 'big.jpg', mimeType: 'image/jpeg', fileSize: 11 * 1024 * 1024 }] } as never);
    await render(withQuery(<MedicalRecordsScreen />));
    await settle();
    // The button stays disabled until the list has loaded.
    await waitFor(() => expect(text()).toContain('0 of 50 files'));
    await tapLabel('Add from gallery');
    await flush();
    expect(upload).not.toHaveBeenCalled();
    expect(text()).toContain('One photo is over 10 MB and was not added.');
  });

  it('deletes a file once confirmed', async () => {
    vi.spyOn(records, 'list').mockResolvedValue({ documents: [doc('a', 'p-self')], max: 50 });
    const remove = vi.spyOn(records, 'remove').mockResolvedValue({ id: 'a', removed: true });
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(withQuery(<MedicalRecordsScreen />));
    await settle();
    await waitFor(() => expect($('record-a')).not.toBeNull());

    await tapLabel('Delete a.jpg');
    const buttons = alert.mock.calls[0]![2]!;
    expect(remove).not.toHaveBeenCalled();
    await act(async () => buttons.find((b) => b.text === 'Delete')!.onPress!());
    await settle();
    expect(remove).toHaveBeenCalledWith('a');
    expect($('record-a')).toBeNull();
  });
});

describe("doctor: the patient's health record", () => {
  const OPEN: SharedRecord = {
    shared: true,
    until: '2026-12-08T06:30:00.000Z',
    reports: [{ id: 'r1', label: 'CBC', isFullReport: false, date: '2026-11-01T05:00:00Z' }],
    consultations: [{
      id: 'old', startsAt: '2026-10-01T05:00:00Z', type: 'VIDEO', doctorName: 'Dr Iyer', specialty: 'Cardiology',
      note: { complaints: 'Chest pain', findings: null, diagnosis: 'GERD', advice: null, followUpDays: 14 } as never,
      prescription: null, attachments: [{ id: 'att1', name: 'ecg.jpg', mimeType: 'image/jpeg', sizeBytes: 2048, uploadedAt: '2026-10-01T04:00:00Z' }],
    }],
    documents: [],
  };

  it('loads nothing until the doctor asks', async () => {
    const get = vi.spyOn(doctor, 'sharedRecord').mockResolvedValue(OPEN);
    await render(<SharedRecordPanel consultationId="c1" />);
    expect(get).not.toHaveBeenCalled();
    await tapLabel('Open health record');
    await flush();
    expect(get).toHaveBeenCalledWith('c1');
    expect(text()).toContain('Each file you open is recorded.');
  });

  it('opens a report and a past visit file one at a time', async () => {
    vi.spyOn(doctor, 'sharedRecord').mockResolvedValue(OPEN);
    const openItem = vi.spyOn(doctor, 'openSharedItem')
      .mockResolvedValueOnce({ kind: 'report', viewToken: 'tok' })
      .mockResolvedValueOnce({ kind: 'attachment', name: 'ecg.jpg', mimeType: 'image/jpeg', url: 'https://s3.test/ecg' });
    await render(<SharedRecordPanel consultationId="c1" />);
    await tapLabel('Open health record');
    await flush();

    await tapLabel('Open CBC (partial), Sun, 1 Nov');
    await flush();
    expect(openItem).toHaveBeenLastCalledWith('c1', 'reports', 'r1');
    expect(vi.mocked(WebBrowser.openBrowserAsync).mock.calls[0]![0]).toMatch(/\/api\/reports\/public\/tok$/);

    await tapLabel('Past visits, 1');
    await tapLabel('Thu, 1 Oct, Dr Iyer, Cardiology, GERD');
    expect(text()).toContain('Chest pain');
    expect(text()).toContain('Follow-up advised in 14 days');
    await tapLabel('Open ecg.jpg, Thu, 1 Oct · 2 KB');
    await flush();
    expect(openItem).toHaveBeenLastCalledWith('c1', 'attachments', 'att1');
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://s3.test/ecg');
  });

  it('a double tap opens one view; a failed refresh says so and keeps the lists', async () => {
    vi.spyOn(doctor, 'sharedRecord').mockResolvedValueOnce(OPEN).mockRejectedValueOnce({ isAxiosError: true, response: { status: 500, data: { error: 'Server error' } } });
    const pending = deferred<{ kind: 'report'; viewToken: string }>();
    const openItem = vi.spyOn(doctor, 'openSharedItem').mockReturnValue(pending.promise);
    await render(<SharedRecordPanel consultationId="c1" />);
    await tapLabel('Open health record');
    await flush();

    const report = byLabel('Open CBC (partial), Sun, 1 Nov')!;
    await act(async () => { report.click(); report.click(); });
    await act(async () => pending.resolve({ kind: 'report', viewToken: 'tok' }));
    await flush();
    expect(openItem).toHaveBeenCalledTimes(1);

    await tapLabel('Refresh health record');
    await flush();
    expect(text()).toContain('Server error Showing what loaded earlier.');
    expect(text()).toContain('Lab reports (1)');
  });

  it('says why the record is closed, and shows an open that failed', async () => {
    vi.spyOn(doctor, 'sharedRecord').mockResolvedValueOnce({ shared: false, reason: 'ENDED', until: '2026-12-08T06:30:00.000Z' }).mockResolvedValueOnce(OPEN);
    vi.spyOn(doctor, 'openSharedItem').mockRejectedValue({ isAxiosError: true, response: { status: 403, data: { error: 'Access to this record has ended' } } });
    await render(<SharedRecordPanel consultationId="c1" />);
    await tapLabel('Open health record');
    await flush();
    expect(text()).toContain('Access to this health record ended on Tue, 8 Dec.');

    await tapLabel('Refresh health record');
    await flush();
    await tapLabel('Open CBC (partial), Sun, 1 Nov');
    await flush();
    expect(text()).toContain('Access to this record has ended');
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });
});

describe('doctor: Patients', () => {
  const row = (id: string, name: string) => ({ id, name, age: 40, gender: 'Male', visits: 2, lastVisitAt: '2026-11-20T05:00:00Z' });

  it('searches by name and adds the next page to the same search', async () => {
    const list = vi.spyOn(doctor, 'patients').mockImplementation(async (q, page) => {
      if (q === 'ra') return { items: [row('p3', 'Ravi')], nextPage: null };
      return page === 1 ? { items: [row('p1', 'Anil')], nextPage: 2 } : { items: [row('p2', 'Bina')], nextPage: null };
    });
    await render(withQuery(<DoctorPatientsScreen />));
    await settle();
    await waitFor(() => expect(text()).toContain('Anil'));
    expect(text()).toContain('2 bookings · last Fri, 20 Nov');

    await tapLabel('Show more');
    await settle();
    expect(list).toHaveBeenLastCalledWith('', 2);
    expect(text()).toContain('Bina');

    await type('patient-search', 'ra');
    await settle(350);
    await settle();
    expect(list).toHaveBeenLastCalledWith('ra', 1);
    expect(text()).toContain('Ravi');
    expect(text()).not.toContain('Anil');
    expect(byLabel('Show more')).toBeNull();
  });
});
