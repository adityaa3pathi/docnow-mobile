import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AllergyAlert } from '@/components/doctor/allergy-alert';
import DoctorConsultations from '@/app/doctor/consultations';
import BookScreen from '@/app/consult/book';
import { markAllergyPrompt } from '@/lib/allergy-prompt';
import { consult, doctor as doctorApi, people, type Person } from '@/lib/consult/api';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { cleanup, deferred, flush, render, waitFor } from '@/test-utils/render';
import { AllergyPrompt } from './allergy-prompt';
import { HealthDetailsForm } from './health-details-form';

const user = vi.hoisted(() => ({ current: { id: 'u1', name: 'Asha', mobile: '9876543210' } as { id: string; name: string; mobile: string } | null }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: user.current, signOut: vi.fn() }) }));
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({ doctorId: 'd1', slotId: 's1' }),
}));
vi.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    default: {
      getItem: vi.fn(async (k: string) => store.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => void store.set(k, v)),
      removeItem: vi.fn(async (k: string) => void store.delete(k)),
      clear: () => store.clear(),
    },
  };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));

const SELF: Person = { id: 'p-self', name: 'Asha', relation: 'Self', age: 34, gender: 'Female', allergies: [], allergiesConfirmedAt: null };

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tap(label: string) {
  const el = byLabel(label);
  if (!el) throw new Error(`Nothing labelled "${label}"`);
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

beforeEach(() => {
  vi.restoreAllMocks();
  (AsyncStorage as unknown as { clear: () => void }).clear();
  user.current = { id: 'u1', name: 'Asha', mobile: '9876543210' };
});
afterEach(async () => cleanup());

describe('allergy question', () => {
  it('needs an answer before saving, and sends "no known allergies" as the flag', async () => {
    const save = vi.spyOn(people, 'saveHealth').mockResolvedValue({ ...SELF, allergiesConfirmedAt: '2026-11-29T10:00:00Z' });
    const onSaved = vi.fn();
    await render(<HealthDetailsForm person={SELF} mode="allergies" onSaved={onSaved} />);

    await tap('Save');
    expect(text()).toContain('Add an allergy, or tick "No known allergies".');
    expect(save).not.toHaveBeenCalled();

    await tap('No known allergies');
    await tap('Save');
    await flush();
    expect(save).toHaveBeenCalledWith('p-self', { noKnownAllergies: true });
    expect(onSaved).toHaveBeenCalled();
  });

  it('saves an allergy that was typed but never added', async () => {
    const save = vi.spyOn(people, 'saveHealth').mockResolvedValue({ ...SELF, allergies: ['Penicillin'] });
    await render(<HealthDetailsForm person={SELF} mode="allergies" onSaved={vi.fn()} />);
    await type('health-allergies', 'Penicillin, Peanuts');
    await tap('Save');
    await flush();
    expect(save).toHaveBeenCalledWith('p-self', { allergies: ['Penicillin', 'Peanuts'] });
  });

  it('after saving, a typed entry shows as a chip, so a later save keeps it', async () => {
    const save = vi.spyOn(people, 'saveHealth')
      .mockResolvedValueOnce({ ...SELF, allergies: ['Penicillin'], allergiesConfirmedAt: '2026-11-29T10:00:00Z' })
      .mockResolvedValueOnce({ ...SELF, allergies: ['Penicillin'], bloodGroup: 'O+', allergiesConfirmedAt: '2026-11-29T10:00:00Z' });
    await render(<HealthDetailsForm person={SELF} onSaved={vi.fn()} />);
    await type('health-allergies', 'Penicillin');
    await tap('Save');
    await flush();
    expect(byLabel('Remove Penicillin')).not.toBeNull();
    expect((document.querySelector('[data-testid="health-allergies"]') as HTMLInputElement).value).toBe('');
    await tap('Blood group O+');
    await tap('Save');
    await flush();
    expect(save).toHaveBeenLastCalledWith('p-self', expect.objectContaining({ allergies: ['Penicillin'], bloodGroup: 'O+' }));
  });

  it('full form sends conditions, medicines and blood group too', async () => {
    const save = vi.spyOn(people, 'saveHealth').mockResolvedValue(SELF);
    await render(<HealthDetailsForm person={{ ...SELF, chronicConditions: ['Diabetes'] }} onSaved={vi.fn()} />);
    await tap('Add Sulfa drugs');
    await tap('Blood group O+');
    await tap('Save');
    await flush();
    expect(save).toHaveBeenCalledWith('p-self', { allergies: ['Sulfa drugs'], chronicConditions: ['Diabetes'], currentMedications: [], bloodGroup: 'O+' });
  });
});

describe('doctor allergy banner', () => {
  it('is red with the list, amber when nobody asked, and says "none" only when confirmed', async () => {
    await render(<AllergyAlert allergies={['Penicillin', 'Sulfa']} />);
    expect(text()).toContain('ALLERGIES: Penicillin, Sulfa');
    await cleanup();
    await render(<AllergyAlert allergies={[]} allergiesConfirmedAt={null} />);
    expect(text()).toContain('Allergies not confirmed. Ask the patient before prescribing.');
    await cleanup();
    await render(<AllergyAlert allergies={[]} allergiesConfirmedAt="2026-11-29T10:00:00Z" />);
    expect(text()).toContain('No known allergies (told by the patient)');
  });
});

describe('after sign-up', () => {
  it('asks the new account once; skipping clears it', async () => {
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    await markAllergyPrompt('98765 43210');
    await render(<AllergyPrompt />);
    await waitFor(() => expect(text()).toContain('Any allergies?'));
    await tap('Skip for now');
    expect(text()).not.toContain('Any allergies?');
    expect(await AsyncStorage.getItem('docnow_allergy_prompt')).toBeNull();
  });

  it('does not ask a different account', async () => {
    const ensure = vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    await markAllergyPrompt('9000000000');
    await render(<AllergyPrompt />);
    await flush();
    expect(text()).not.toContain('Any allergies?');
    expect(ensure).not.toHaveBeenCalled();
  });
});

describe('booking for yourself', () => {
  const slot = { id: 's1', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z' };
  beforeEach(() => {
    vi.spyOn(people, 'ensureSelf').mockResolvedValue(SELF);
    vi.spyOn(consult, 'doctor').mockResolvedValue({ id: 'd1', displayName: 'Dr Rao', consultationFee: 500, specialty: { id: 'x', name: 'GP', slug: 'gp' } } as never);
    vi.spyOn(consult, 'slots').mockResolvedValue([slot] as never);
    vi.spyOn(consult, 'promos').mockResolvedValue([]);
  });

  it('asks about never-answered allergies, and Pay waits for typed ones', async () => {
    vi.spyOn(people, 'list').mockResolvedValue([SELF]);
    const create = vi.spyOn(consult, 'createBooking');
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(text()).toContain('Do you have any allergies?'));

    await type('health-allergies', 'Peanuts');
    await tap('Pay ₹500');
    expect(text()).toContain('Save your allergy answer, or press Skip for now, before paying.');
    expect(create).not.toHaveBeenCalled();

    await tap('Skip for now');
    expect(text()).not.toContain('Do you have any allergies?');
  });

  it('does not ask when the answer is already on file', async () => {
    vi.spyOn(people, 'list').mockResolvedValue([{ ...SELF, allergiesConfirmedAt: '2026-11-29T10:00:00Z' }]);
    await render(withQuery(<BookScreen />));
    await waitFor(() => expect(text()).toContain('Review and pay'));
    expect(text()).not.toContain('Do you have any allergies?');
  });
});

describe('doctor consultation search', () => {
  it('searches by name once typing pauses, and by a quick date range', async () => {
    const list = vi.spyOn(doctorApi, 'consultations').mockResolvedValue({ items: [], nextCursor: null } as never);
    await render(withQuery(<DoctorConsultations />));
    await flush();
    expect(list).toHaveBeenLastCalledWith('upcoming', null, {});

    await type('history-search', '  Asha ');
    // The search waits for typing to pause (300 ms).
    await act(async () => new Promise((r) => setTimeout(r, 350)));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith('upcoming', null, { q: 'Asha' }));
    await waitFor(() => expect(text()).toContain('No consultations match'));

    await tap('Past');
    await tap('Last 7 days');
    await waitFor(() => {
      const [, , filters] = list.mock.calls.at(-1)!;
      expect(list.mock.calls.at(-1)![0]).toBe('past');
      expect(filters).toMatchObject({ q: 'Asha', from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    });
  });
});

describe('doctor consultation search, details', () => {
  it('dims the old list and hides Load more while a new search loads', async () => {
    const row = { id: 'c1', startsAt: '2099-01-01T05:00:00Z', endsAt: '2099-01-01T05:15:00Z', status: 'CONFIRMED', type: 'VIDEO', patientName: 'Ravi' };
    const pending = deferred<never>();
    vi.spyOn(doctorApi, 'consultations').mockImplementation(async (_s, _c, f) =>
      f && 'q' in f ? pending.promise : ({ items: [row], nextCursor: 'next' } as never));
    await render(withQuery(<DoctorConsultations />));
    await waitFor(() => expect(byLabel('Load more')).not.toBeNull());
    await type('history-search', 'Asha');
    await act(async () => new Promise((r) => setTimeout(r, 350)));
    await waitFor(() => expect(text()).toContain('Searching...'));
    expect(byLabel('Load more')).toBeNull();
  });

  it('a custom day starts empty ("Any date") and can be cleared', async () => {
    const list = vi.spyOn(doctorApi, 'consultations').mockResolvedValue({ items: [], nextCursor: null } as never);
    // The picker answers "set" with 20 Nov.
    vi.mocked(DateTimePickerAndroid.open).mockImplementation(((o: { onChange?: (e: { type: string }, d?: Date) => void }) =>
      o.onChange?.({ type: 'set' }, new Date(2026, 10, 20, 12, 0))) as unknown as typeof DateTimePickerAndroid.open);
    await render(withQuery(<DoctorConsultations />));
    await tap('Custom');
    expect(byLabel('From, Any date. Tap to change')).not.toBeNull();
    await tap('From, Any date. Tap to change');
    await waitFor(() => expect(list.mock.calls.at(-1)![2]).toEqual({ from: '2026-11-20' }));
    await tap('Clear From');
    await waitFor(() => expect(list.mock.calls.at(-1)![2]).toEqual({}));
  });
});
