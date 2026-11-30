import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { Vibration } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctor as doctorApi } from '@/lib/consult/api';
import type { DoctorInstantState, DoctorMe } from '@/lib/consult/types';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';
import { InstantDeskProvider, InstantSwitch, RING_VIBRATION } from './instant-desk';

vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn() },
  usePathname: () => '/practice',
}));

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null) {
  if (!el) throw new Error('Element not found');
  await act(async () => el.click());
}
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await flush();
  }
}
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await flush();
}

function desk(over: Partial<DoctorInstantState> = {}): DoctorInstantState {
  return {
    eligible: true,
    online: false,
    onlineSince: null,
    offlineReason: null,
    inConsult: false,
    bookedSoon: false,
    ring: null,
    accepted: null,
    toJoin: null,
    serverTime: new Date().toISOString(),
    ...over,
  };
}
const RING = () => ({
  id: 'ir1',
  ringExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  reason: 'fever since yesterday',
  patientAge: 34,
  patientGender: 'F',
  allergies: ['Penicillin'],
  allergiesConfirmed: true,
  feePaise: 35000,
});

async function mount(enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <QueryClientProvider client={client}>
      <InstantDeskProvider enabled={enabled}>
        <InstantSwitch />
      </InstantDeskProvider>
    </QueryClientProvider>,
  );
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.restoreAllMocks();
  vi.mocked(router.push).mockClear();
  vi.spyOn(doctorApi, 'me').mockResolvedValue({ id: 'd1', status: 'APPROVED', displayName: 'Dr Rao' } as DoctorMe);
});
afterEach(async () => {
  await cleanup();
  vi.useRealTimers();
});

describe('Instant consults for the doctor', () => {
  it('shows nothing to a doctor who does not take instant consults, or before sign-in', async () => {
    const state = vi.spyOn(doctorApi, 'instantState').mockResolvedValue(desk({ eligible: false }));
    await mount();
    expect($('instant-switch')).toBeNull();
    await cleanup();

    state.mockClear();
    await mount(false);
    expect(state).not.toHaveBeenCalled();
    expect($('instant-switch')).toBeNull();
  });

  it('goes online, checks in, rings with vibration, and accepts', async () => {
    vi.spyOn(doctorApi, 'instantState').mockResolvedValue(desk({ offlineReason: 'MISSED_RINGS' }));
    const setOnline = vi.spyOn(doctorApi, 'setOnline').mockResolvedValue(desk({ online: true, onlineSince: new Date().toISOString() }));
    const checkIn = vi.spyOn(doctorApi, 'checkIn').mockResolvedValue(desk({ online: true, onlineSince: new Date().toISOString() }));
    const vibrate = vi.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    const stopVibrate = vi.spyOn(Vibration, 'cancel').mockImplementation(() => {});
    await mount();
    await waitFor(() => expect($('instant-switch')).not.toBeNull());
    expect(text()).toContain('You missed 2 requests in a row, so we set you offline.');
    expect(byLabel('Instant consults')?.getAttribute('aria-checked')).toBe('false');

    await tap(byLabel('Instant consults'));
    await settle();
    expect(setOnline).toHaveBeenCalledWith(true);
    expect(byLabel('Instant consults')?.getAttribute('aria-checked')).toBe('true');
    expect(text()).toContain('Online · 0 min');
    expect(text()).not.toContain('You missed 2 requests');

    checkIn.mockResolvedValue(desk({ online: true, onlineSince: new Date().toISOString(), ring: RING() }));
    await wait(3000);
    expect(checkIn).toHaveBeenCalled();
    await waitFor(() => expect($('instant-ring')).not.toBeNull());
    expect(text()).toContain('Female, 34');
    expect(text()).toContain('fever since yesterday');
    expect(text()).toContain('Penicillin');
    expect(text()).toContain('₹350 (your fee)');
    expect(vibrate).toHaveBeenCalledWith(RING_VIBRATION, true);

    // A second check-in with the same ring does not restart the buzz.
    await wait(3000);
    expect(vibrate).toHaveBeenCalledTimes(1);

    const accept = vi.spyOn(doctorApi, 'acceptInstant').mockResolvedValue(desk({
      online: true,
      accepted: { id: 'ir1', reason: 'fever since yesterday', patientName: 'Asha', patientAge: 34, patientGender: 'F', payBy: new Date(Date.now() + 180_000).toISOString(), consultationId: null, paid: false },
    }));
    await tap(byLabel('Accept'));
    await settle();
    expect(accept).toHaveBeenCalledWith('ir1');
    expect($('instant-ring')).toBeNull();
    expect(stopVibrate).toHaveBeenCalled();
    expect(text()).toMatch(/Waiting for Asha to pay · 3:00|Waiting for Asha to pay · 2:59/);
  });

  it('opens the consultation once the patient has paid, only once', async () => {
    vi.spyOn(doctorApi, 'instantState').mockResolvedValue(desk({ toJoin: { consultationId: 'c9', patientName: 'Asha', reason: 'fever' } }));
    await mount();
    await waitFor(() => expect(text()).toContain('Asha has paid.'));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/doctor/consultations/[id]', params: { id: 'c9' } });
    await wait(3000);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('declines a ring, and says why an action failed', async () => {
    vi.spyOn(doctorApi, 'instantState').mockResolvedValue(desk({ online: true, ring: RING() }));
    vi.spyOn(doctorApi, 'checkIn').mockResolvedValue(desk({ online: true, ring: RING() }));
    vi.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    vi.spyOn(Vibration, 'cancel').mockImplementation(() => {});
    const decline = vi.spyOn(doctorApi, 'declineInstant').mockRejectedValueOnce(Object.assign(new Error('x'), {
      isAxiosError: true,
      response: { status: 409, data: { error: 'This request is no longer ringing.' } },
    }));
    await mount();
    await waitFor(() => expect($('instant-ring')).not.toBeNull());
    await tap(byLabel('Decline'));
    await settle();
    expect(decline).toHaveBeenCalledWith('ir1');
    expect(text()).toContain('This request is no longer ringing.');
  });
});
