import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import VitalsScreen from '@/app/account/vitals';
import { SharedRecordPanel } from '@/components/doctor/shared-record-panel';
import { doctor, people, type Person } from '@/lib/consult/api';
import type { SharedRecord } from '@/lib/consult/types';
import { vitalsApi, type PeriodLog, type RecordVitals, type VitalReading } from '@/lib/vitals';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';

vi.mock('expo-router', () => ({ router: { push: vi.fn(), replace: vi.fn() }, useLocalSearchParams: () => ({}) }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn(async () => ({ type: 'dismiss' })) }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));

const SELF: Person = { id: 'p-self', name: 'Asha', relation: 'Self', age: 34, gender: 'Female' };
const DAD: Person = { id: 'p-dad', name: 'Ravi', relation: 'Parent', age: 64, gender: 'Male' };
// 30 Nov 2026, 12:00 IST.
const NOW = new Date('2026-11-30T06:30:00Z');

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null, what = '') {
  if (!el) throw new Error(`Element not found ${what}`);
  await act(async () => el.click());
}
const tapLabel = (label: string) => tap(byLabel(label), label);
async function type(id: string, value: string) {
  const el = document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`No input "${id}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** React Query hands results over on a timer; the screen chains two queries (people, then vitals), so give it a few turns. */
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

const bp = (id: string, measuredAt: string, systolic: number, diastolic: number, over: Partial<VitalReading> = {}): VitalReading => ({
  id, kind: 'BP', systolic, diastolic, pulse: null, glucoseMgDl: null, sugarTiming: null, measuredAt, note: null, ...over,
});
const sugar = (id: string, measuredAt: string, glucoseMgDl: number): VitalReading => ({
  id, kind: 'SUGAR', systolic: null, diastolic: null, pulse: null, glucoseMgDl, sugarTiming: 'FASTING', measuredAt, note: null,
});
const period = (id: string, startDate: string, endDate: string | null, over: Partial<PeriodLog> = {}): PeriodLog => ({ id, startDate, endDate, flow: null, symptoms: [], ...over });
const page = (readings: VitalReading[], total = readings.length) => ({ kind: readings[0]?.kind ?? 'BP', days: 90, readings, total, limit: 500 } as const);

beforeEach(() => {
  vi.restoreAllMocks();
  // Only the clock is fixed; timers stay real so React Query settles.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
  vi.spyOn(people, 'list').mockResolvedValue([SELF, DAD]);
});
afterEach(async () => {
  await cleanup();
  vi.useRealTimers();
});

describe('Profile › Vitals: blood pressure and sugar', () => {
  it('shows the trend and the readings, and reads another range on demand', async () => {
    const readings = vi.spyOn(vitalsApi, 'readings').mockResolvedValue(page([bp('b', '2026-11-29T02:30:00Z', 150, 95, { pulse: 88 }), bp('a', '2026-11-20T02:30:00Z', 128, 84)], 140));
    await render(withQuery(<VitalsScreen />));
    await settle();
    await waitFor(() => expect($('reading-b')).not.toBeNull());
    expect(readings).toHaveBeenCalledWith('p-self', 'BP', 90);
    expect(byLabel('Blood pressure trend, 2 readings from 20 Nov to 29 Nov. Every reading is listed below.')).not.toBeNull();
    expect(text()).toContain('150/95 mmHg');
    expect(text()).toContain('Pulse 88');
    expect(text()).toContain('Showing the latest 2 of 140 readings.');
    // Numbers only: nothing that judges a value or advises.
    expect(text()).not.toMatch(/normal|healthy|high blood|low blood|risk|consult a doctor/i);

    await tapLabel('Last year');
    await settle();
    expect(readings).toHaveBeenLastCalledWith('p-self', 'BP', 365);
  });

  it("refuses an impossible value before sending, and shows the server's reason for one it refuses", async () => {
    vi.spyOn(vitalsApi, 'readings').mockResolvedValue(page([]));
    const add = vi.spyOn(vitalsApi, 'addReading').mockRejectedValue(axiosError(400, 'Readings can go back at most 5 years'));
    await render(withQuery(<VitalsScreen />));
    await settle();
    expect(text()).toContain('No blood pressure readings in this period for you');

    await tapLabel('Add blood pressure reading');
    await type('bp-systolic', '400');
    await type('bp-diastolic', '80');
    await tapLabel('Save reading');
    expect(text()).toContain('The upper (systolic) number must be between 50 and 300 mmHg');
    expect(add).not.toHaveBeenCalled();

    await type('bp-systolic', '128');
    await tapLabel('Save reading');
    await flush();
    expect(add).toHaveBeenCalledWith('p-self', { kind: 'BP', systolic: 128, diastolic: 80, pulse: null, measuredAt: '2026-11-30T06:30:00.000Z', note: undefined });
    expect(text()).toContain('Readings can go back at most 5 years');
  });

  it('adds a sugar reading and reads the list again', async () => {
    const readings = vi.spyOn(vitalsApi, 'readings').mockResolvedValueOnce(page([])).mockResolvedValue(page([sugar('s1', '2026-11-30T02:00:00Z', 104)]));
    const add = vi.spyOn(vitalsApi, 'addReading').mockResolvedValue(sugar('s1', '2026-11-30T02:00:00Z', 104));
    await render(withQuery(<VitalsScreen />));
    await settle();
    await tapLabel('Blood sugar');
    await settle();
    expect(readings).toHaveBeenLastCalledWith('p-self', 'SUGAR', 90);

    await tapLabel('Add blood sugar reading');
    await type('sugar-value', '104');
    await tapLabel('Save reading');
    expect(text()).toContain('Choose when it was measured: fasting, before a meal, after a meal or random');
    await tapLabel('Fasting');
    await type('reading-note', ' before tea ');
    await tapLabel('Save reading');
    await settle();
    expect(add).toHaveBeenCalledWith('p-self', expect.objectContaining({ kind: 'SUGAR', glucoseMgDl: 104, sugarTiming: 'FASTING', note: 'before tea' }));
    await waitFor(() => expect($('reading-s1')).not.toBeNull());
    expect(byLabel('Save reading')).toBeNull();
  });

  it('deletes a reading once confirmed', async () => {
    vi.spyOn(vitalsApi, 'readings').mockResolvedValueOnce(page([bp('a', '2026-11-20T02:30:00Z', 128, 84)])).mockResolvedValue(page([]));
    const remove = vi.spyOn(vitalsApi, 'removeReading').mockResolvedValue({ id: 'a', removed: true });
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(withQuery(<VitalsScreen />));
    await settle();
    await waitFor(() => expect($('reading-a')).not.toBeNull());

    await tap(document.querySelector<HTMLElement>('[aria-label^="Delete the reading 128/84 mmHg"]'));
    expect(remove).not.toHaveBeenCalled();
    await act(async () => alert.mock.calls[0]![2]!.find((b) => b.text === 'Delete')!.onPress!());
    await settle();
    expect(remove).toHaveBeenCalledWith('a');
    expect($('reading-a')).toBeNull();
  });

  it("switches person: each person's own readings, and no Periods tab for a man", async () => {
    const readings = vi.spyOn(vitalsApi, 'readings').mockResolvedValue(page([]));
    await render(withQuery(<VitalsScreen />));
    await settle();
    expect(byLabel('Periods')).not.toBeNull();

    await tapLabel('Ravi · Parent');
    await settle();
    expect(readings).toHaveBeenLastCalledWith('p-dad', 'BP', 90);
    expect(byLabel('Periods')).toBeNull();
    expect(text()).toContain('for Ravi');
  });

  it('a person without Periods sends the tab back to blood pressure for good', async () => {
    vi.spyOn(people, 'list').mockResolvedValue([SELF, DAD, { ...SELF, id: 'p-sis', name: 'Neha', relation: 'Sibling' }]);
    vi.spyOn(vitalsApi, 'readings').mockResolvedValue(page([]));
    const periods = vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: [], estimate: null });
    await render(withQuery(<VitalsScreen />));
    await settle();
    await tapLabel('Periods');
    await settle();
    expect(periods).toHaveBeenCalledWith('p-self');

    await tapLabel('Ravi · Parent');
    await settle();
    await tapLabel('Neha · Sibling');
    await settle();
    expect(periods).not.toHaveBeenCalledWith('p-sis');
    expect(byLabel('Add blood pressure reading')).not.toBeNull();
  });

  it('a failed refresh says so and keeps the readings', async () => {
    vi.spyOn(vitalsApi, 'readings').mockResolvedValueOnce(page([bp('a', '2026-11-20T02:30:00Z', 128, 84)])).mockRejectedValue(axiosError(500, 'Server error'));
    vi.spyOn(vitalsApi, 'addReading').mockResolvedValue(bp('b', '2026-11-30T06:30:00Z', 120, 80));
    await render(withQuery(<VitalsScreen />));
    await settle();
    await tapLabel('Add blood pressure reading');
    await type('bp-systolic', '120');
    await type('bp-diastolic', '80');
    await tapLabel('Save reading');
    await settle();
    await waitFor(() => expect(text()).toContain('Server error Showing what loaded earlier.'));
    expect($('reading-a')).not.toBeNull();
  });
});

describe('Profile › Vitals: periods', () => {
  const LOGS = [period('p2', '2026-11-27', null, { flow: 'MEDIUM', symptoms: ['CRAMPS'] }), period('p1', '2026-10-30', '2026-11-02')];
  const ESTIMATE = { nextStart: '2026-12-25', averageCycleDays: 28, cyclesUsed: 3, passed: false };

  async function openPeriods() {
    vi.spyOn(vitalsApi, 'readings').mockResolvedValue(page([]));
    await render(withQuery(<VitalsScreen />));
    await settle();
    await tapLabel('Periods');
    await settle();
  }

  it('shows the logs, the calendar and the next start labelled as an estimate', async () => {
    vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: LOGS, estimate: ESTIMATE });
    await openPeriods();
    await waitFor(() => expect($('period-p2')).not.toBeNull());
    expect(text()).toContain('Next period estimated around 25 Dec 2026');
    expect(text()).toContain('not a medical prediction');
    expect(text()).not.toMatch(/fertil|ovulat/i);
    expect(text()).toContain('27 Nov 2026 · still going');
    expect(text()).toContain('4 days · Medium · Cramps');
    expect(byLabel('28 Nov 2026, period')).not.toBeNull();
    expect(byLabel('Period calendar, November 2026')).not.toBeNull();

    await tapLabel('Next month');
    expect(byLabel('25 Dec 2026, estimated start')).not.toBeNull();
  });

  it('asks for three periods before estimating', async () => {
    vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: [], estimate: null });
    await openPeriods();
    expect(text()).toContain('Log at least three periods to see an estimate of the next one.');
    expect(text()).toContain('No periods logged yet for you');
    expect(byLabel('Period ended today')).toBeNull();
  });

  it('ends the ongoing period today with one change, even on a double tap', async () => {
    vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: LOGS, estimate: ESTIMATE });
    const edit = vi.spyOn(vitalsApi, 'editPeriod').mockResolvedValue({ ...LOGS[0]!, endDate: '2026-11-30' });
    await openPeriods();
    const button = byLabel('Period ended today')!;
    await act(async () => { button.click(); button.click(); });
    await settle();
    expect(edit).toHaveBeenCalledTimes(1);
    expect(edit).toHaveBeenCalledWith('p2', { endDate: '2026-11-30' });
  });

  it("logs a period with symptoms, and shows the server's reason for an overlap", async () => {
    vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: [], estimate: null });
    const add = vi.spyOn(vitalsApi, 'addPeriod')
      .mockRejectedValueOnce(axiosError(409, 'This overlaps the period logged from 2026-11-27. Edit that one instead.'))
      .mockResolvedValue(period('p3', '2026-11-30', null));
    await openPeriods();
    await tapLabel('Log period');
    await tapLabel('Heavy');
    await tapLabel('Cramps');
    await tapLabel('Tiredness');
    await tapLabel('Cramps');
    await tapLabel('Save period');
    await flush();
    expect(add).toHaveBeenCalledWith('p-self', { startDate: '2026-11-30', endDate: null, flow: 'HEAVY', symptoms: ['FATIGUE'] });
    expect(text()).toContain('This overlaps the period logged from 2026-11-27. Edit that one instead.');

    await tapLabel('Save period');
    await settle();
    expect(add).toHaveBeenCalledTimes(2);
    expect(byLabel('Save period')).toBeNull();
  });

  it('edits a period and deletes one once confirmed', async () => {
    vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: LOGS, estimate: ESTIMATE });
    const edit = vi.spyOn(vitalsApi, 'editPeriod').mockResolvedValue(LOGS[1]!);
    const remove = vi.spyOn(vitalsApi, 'removePeriod').mockResolvedValue({ id: 'p1', removed: true });
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    await openPeriods();

    await tapLabel('Edit the period from 30 Oct 2026');
    await tapLabel('Light');
    await tapLabel('Save changes');
    await settle();
    expect(edit).toHaveBeenCalledWith('p1', { startDate: '2026-10-30', endDate: '2026-11-02', flow: 'LIGHT', symptoms: [] });

    await tapLabel('Delete the period from 30 Oct 2026');
    await act(async () => alert.mock.calls[0]![2]!.find((b) => b.text === 'Delete')!.onPress!());
    await settle();
    expect(remove).toHaveBeenCalledWith('p1');
  });

  it('deleting the log being edited closes its form', async () => {
    vi.spyOn(vitalsApi, 'periods').mockResolvedValue({ logs: LOGS, estimate: ESTIMATE });
    vi.spyOn(vitalsApi, 'removePeriod').mockResolvedValue({ id: 'p1', removed: true });
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    await openPeriods();
    await tapLabel('Edit the period from 30 Oct 2026');
    expect(byLabel('Save changes')).not.toBeNull();
    await tapLabel('Delete the period from 30 Oct 2026');
    await act(async () => alert.mock.calls[0]![2]!.find((b) => b.text === 'Delete')!.onPress!());
    await settle();
    expect(byLabel('Save changes')).toBeNull();
  });
});

describe("doctor: Vitals in the patient's health record", () => {
  const VITALS: RecordVitals = {
    since: '2026-08-30',
    totals: { bp: 40, sugar: 1, periods: 2 },
    // Oldest first on purpose: "Latest" goes by time, not by list order.
    bp: [bp('b1', '2026-11-20T02:30:00Z', 128, 84), bp('b2', '2026-11-29T02:30:00Z', 150, 95, { note: 'morning' })],
    sugar: [sugar('s1', '2026-11-28T02:30:00Z', 104)],
    periods: [period('p1', '2026-11-01', '2026-11-05', { flow: 'HEAVY', symptoms: ['CRAMPS'] })],
    periodEstimate: { nextStart: '2026-11-29', averageCycleDays: 28, cyclesUsed: 3, passed: true },
  };
  const record = (vitals?: RecordVitals | null): SharedRecord => ({
    shared: true, until: '2026-12-08T06:30:00.000Z', reports: [], consultations: [], documents: [], ...(vitals !== undefined ? { vitals } : {}),
  });

  it('shows the latest readings, the trend and the periods in a Vitals tab', async () => {
    vi.spyOn(doctor, 'sharedRecord').mockResolvedValue(record(VITALS));
    await render(<SharedRecordPanel consultationId="c1" />);
    await tapLabel('Open health record');
    await flush();
    expect(text()).not.toContain('open on the DocNow website');

    // Counts every reading and log, not only the latest ones sent.
    await tapLabel('Vitals, 43');
    expect(text()).toContain('Typed in by the patient (not measured by DocNow). Readings since 30 Aug 2026.');
    expect(text()).toContain('Latest 150/95 mmHg');
    expect(text()).toContain('Showing the latest 2 of 40 readings in this period; the chart covers only these.');
    expect(byLabel('Blood pressure trend, 2 readings from 20 Nov to 29 Nov. Every reading is listed below.')).not.toBeNull();
    // One sugar reading: no chart, just the reading.
    expect(byLabel('Blood sugar trend, 1 reading from 28 Nov to 28 Nov. Every reading is listed below.')).toBeNull();
    expect(text()).toContain('The latest 1 of 2 logged periods.');
    expect(text()).toContain("Patient's estimated next start: 29 Nov 2026.");
    expect(text()).toContain('1 Nov 2026 – 5 Nov 2026');
    expect(text()).toContain('Heavy · Cramps');

    expect(text()).not.toContain('128/84 mmHg');
    await tapLabel('Show all 2 blood pressure readings');
    expect(text()).toContain('128/84 mmHg');
  });

  it('says vitals are not included under a consent from before vitals', async () => {
    vi.spyOn(doctor, 'sharedRecord').mockResolvedValue(record(null));
    await render(<SharedRecordPanel consultationId="c1" />);
    await tapLabel('Open health record');
    await flush();
    expect(text()).toContain('Vitals are not included: the patient agreed to sharing before vitals were part of it.');
    expect(document.querySelector('[aria-label^="Vitals,"]')).toBeNull();
  });

  it('an older server that leaves vitals out shows neither the tab nor the note', async () => {
    vi.spyOn(doctor, 'sharedRecord').mockResolvedValue(record());
    await render(<SharedRecordPanel consultationId="c1" />);
    await tapLabel('Open health record');
    await flush();
    expect(text()).not.toContain('Vitals are not included');
    expect(document.querySelector('[aria-label^="Vitals,"]')).toBeNull();
  });
});
