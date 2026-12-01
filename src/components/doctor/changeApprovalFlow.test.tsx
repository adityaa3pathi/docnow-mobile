import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AxiosError, type AxiosResponse } from 'axios';

import { DOCTOR_ME_KEY } from '@/hooks/use-doctor-me';
import { doctor as doctorApi } from '@/lib/consult/api';
import type { DoctorChangeRequest, DoctorMe } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { DoctorHome } from './doctor-home';
import { ProfileDetails } from './profile-details';
import { WeeklyHours } from './weekly-hours';

vi.mock('expo-router', () => ({ router: { push: vi.fn() }, useNavigation: () => ({ addListener: () => () => {} }) }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));

const MONDAY_9_TO_1 = { dayOfWeek: 1, startMinute: 540, endMinute: 780 };

const ME: DoctorMe = {
  id: 'd1', userId: 'u1', displayName: 'Dr Asha Rao', photoUrl: null, qualification: 'MBBS', experienceYears: 5, languages: ['English'],
  bio: 'Family doctor', consultationFee: 500, slotMinutes: 15, specialty: { id: 's1', name: 'General Physician', slug: 'gp' },
  gender: 'Female', registrationNumber: 'R1', registrationCouncil: 'DMC', status: 'APPROVED', statusReason: null, specialtyId: 's1',
  availability: [MONDAY_9_TO_1], changeRequests: [],
};

const request = (over: Partial<DoctorChangeRequest>): DoctorChangeRequest => ({
  id: 'req-1', kind: 'AVAILABILITY', status: 'PENDING', payload: { windows: [MONDAY_9_TO_1], slotMinutes: 20 },
  previous: { windows: [MONDAY_9_TO_1], slotMinutes: 15 }, reviewReason: null, createdAt: '2026-11-29T05:00:00.000Z', reviewedAt: null, ...over,
});

let client: QueryClient;
function withDoctor(me: DoctorMe, ui: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(DOCTOR_ME_KEY, me);
  // The screen re-reads /doctor/me on mount; answer with the same doctor.
  vi.spyOn(doctorApi, 'me').mockImplementation(async () => client.getQueryData<DoctorMe>(DOCTOR_ME_KEY) ?? me);
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tap(label: string) {
  const el = byLabel(label);
  if (!el) throw new Error(`Nothing labelled "${label}"`);
  await act(async () => el.click());
}
async function type(id: string, value: string) {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`No input "${id}"`);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const cachedMe = () => client.getQueryData<DoctorMe>(DOCTOR_ME_KEY)!;

beforeEach(() => vi.restoreAllMocks());
afterEach(async () => cleanup());

describe('weekly hours wait for approval', () => {
  it('sends new hours for approval and leaves the live hours alone', async () => {
    const sent = request({});
    const put = vi.spyOn(doctorApi, 'setAvailability').mockResolvedValue({ request: sent });
    await render(withDoctor(ME, <WeeklyHours />));

    await tap('20 minutes');
    await tap('Send for approval');
    await flush();

    expect(put).toHaveBeenCalledWith([MONDAY_9_TO_1], 20);
    expect(text()).toContain('Sent for approval. Your new hours start once a DocNow admin approves them.');
    expect(text()).toContain('Waiting for approval');
    expect(cachedMe().availability).toEqual([MONDAY_9_TO_1]);
    expect(cachedMe().slotMinutes).toBe(15);
    expect(cachedMe().changeRequests?.[0]?.id).toBe('req-1');
  });

  it('says so when the hours match what patients can book already', async () => {
    vi.spyOn(doctorApi, 'setAvailability').mockResolvedValue({ request: null });
    await render(withDoctor(ME, <WeeklyHours />));
    await tap('20 minutes');
    await tap('15 minutes');
    await tap('30 minutes');
    await tap('15 minutes');
    // Back to the live values: nothing to send.
    expect(byLabel('Send for approval')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('starts from the waiting change, shows what changes, and can take it back', async () => {
    const withdraw = vi.spyOn(doctorApi, 'withdrawChange').mockResolvedValue({ success: true });
    await render(withDoctor({ ...ME, changeRequests: [request({})] }, <WeeklyHours />));

    expect(text()).toContain('Waiting for approval');
    expect(text()).toContain('Appointment length');
    expect(text()).toContain('New: 20 minutes');
    expect(byLabel('20 minutes')?.getAttribute('aria-checked')).toBe('true');

    await tap('Take back this change');
    // React Query hands the mutation result over on a timer: microtask flushes alone race it (failed on CI).
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      await flush();
    }

    expect(withdraw).toHaveBeenCalledWith('req-1');
    expect(text()).not.toContain('Waiting for approval');
    expect(cachedMe().changeRequests?.[0]?.status).toBe('WITHDRAWN');
    // The form goes back to the hours patients can book now.
    expect(byLabel('15 minutes')?.getAttribute('aria-checked')).toBe('true');
  });

  it("shows the admin's reason and what was refused when the last change was not approved", async () => {
    await render(withDoctor({ ...ME, changeRequests: [request({ status: 'REJECTED', reviewReason: 'Please keep Monday mornings' })] }, <WeeklyHours />));
    expect(text()).toContain('Your last change was not approved');
    expect(text()).toContain('Reason: Please keep Monday mornings');
    expect(text()).toContain('New: 20 minutes');
  });

  it('rebuilds the form when fresh data shows an admin decided the change meanwhile', async () => {
    // The cache still says waiting; the server already refused it.
    const cached = { ...ME, changeRequests: [request({})] };
    const fresh = { ...ME, changeRequests: [request({ status: 'REJECTED', reviewReason: 'No' })] };
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(DOCTOR_ME_KEY, cached);
    vi.spyOn(doctorApi, 'me').mockResolvedValue(fresh);
    await render(<QueryClientProvider client={client}><WeeklyHours /></QueryClientProvider>);
    await waitFor(() => expect(text()).toContain('Your last change was not approved'));
    // The form now shows the live 15 minutes, not the refused 20.
    expect(byLabel('15 minutes')?.getAttribute('aria-checked')).toBe('true');
  });

  it('a take-back the server refuses (already decided) reloads instead of leaving a dead button', async () => {
    const conflict = new AxiosError('conflict', '409', undefined, undefined, { status: 409, data: { error: 'This change is no longer waiting for approval' } } as AxiosResponse);
    vi.spyOn(doctorApi, 'withdrawChange').mockRejectedValue(conflict);
    await render(withDoctor({ ...ME, changeRequests: [request({})] }, <WeeklyHours />));
    await flush();
    // Meanwhile an admin approved it: the next read shows new live hours and nothing waiting.
    const approved = { ...ME, slotMinutes: 20, changeRequests: [request({ status: 'APPROVED' })] };
    vi.spyOn(doctorApi, 'me').mockResolvedValue(approved);
    await tap('Take back this change');
    await waitFor(() => expect(text()).not.toContain('Waiting for approval'));
    expect(byLabel('20 minutes')?.getAttribute('aria-checked')).toBe('true');
  });

  it('says the waiting change is cancelled when the doctor sends the live hours back', async () => {
    vi.spyOn(doctorApi, 'setAvailability').mockResolvedValue({ request: null });
    await render(withDoctor({ ...ME, changeRequests: [request({})] }, <WeeklyHours />));
    await tap('15 minutes');
    await tap('Send for approval');
    await flush();
    expect(text()).toContain('the change that was waiting for approval is cancelled');
    expect(text()).not.toContain('Waiting for approval');
  });
});

describe('profile details', () => {
  it('sends bio, languages and experience for approval', async () => {
    const pending = request({ id: 'req-2', kind: 'PROFILE', payload: { languages: ['English', 'Hindi'] }, previous: { languages: ['English'] } });
    const patch = vi.spyOn(doctorApi, 'updateMe').mockResolvedValue({ doctor: ME, request: pending });
    await render(withDoctor(ME, <ProfileDetails />));

    await type('profile-languages', 'English, Hindi, , Hindi');
    await tap('Send for approval');
    await flush();

    expect(patch).toHaveBeenCalledWith({ bio: 'Family doctor', languages: ['English', 'Hindi'], experienceYears: 5 });
    // The form shows what was sent, cleaned up.
    expect((document.querySelector('[data-testid="profile-languages"]') as HTMLInputElement).value).toBe('English, Hindi');
    expect(text()).toContain('Sent for approval. Patients see the new details once a DocNow admin approves them.');
    expect(text()).toContain('New: English, Hindi');
    expect(cachedMe().languages).toEqual(['English']);
  });

  it('explains a bad form without calling the server', async () => {
    const patch = vi.spyOn(doctorApi, 'updateMe');
    await render(withDoctor(ME, <ProfileDetails />));
    await type('profile-languages', ' , ');
    await type('profile-experience', '99');
    await tap('Send for approval');
    expect(text()).toContain('Add at least one language.');
    expect(text()).toContain('Enter whole years, from 0 to 70.');
    expect(patch).not.toHaveBeenCalled();
  });

  it('saves gender at once, with no approval', async () => {
    const patch = vi.spyOn(doctorApi, 'updateMe').mockResolvedValue({ doctor: { ...ME, gender: 'Other' }, request: null });
    await render(withDoctor(ME, <ProfileDetails />));
    await tap('Other');
    await waitFor(() => expect(cachedMe().gender).toBe('Other'));
    expect(patch).toHaveBeenCalledWith({ gender: 'Other' });
    expect(text()).not.toContain('Waiting for approval');
  });
});

describe('doctor home', () => {
  it('flags a waiting change and a refused one on their links', async () => {
    vi.spyOn(doctorApi, 'consultations').mockResolvedValue({ items: [], nextCursor: null } as never);
    const changeRequests = [request({}), request({ id: 'old', kind: 'PROFILE', status: 'REJECTED', reviewReason: 'No' })];
    await render(withDoctor({ ...ME, changeRequests }, <DoctorHome />));
    await flush();
    expect(byLabel('Weekly hours. Change waiting for approval. Set when patients can book you')).not.toBeNull();
    expect(byLabel('Your profile. Last change not approved. Photo, gender and the details patients see')).not.toBeNull();
  });
});
