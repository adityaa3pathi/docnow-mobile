/** Home, Profile, search and the Records tab while consult is dark-launched (off for this person). */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FeaturesState } from '@/lib/features';
import { cleanup, flush, render } from '@/test-utils/render';

const flags = vi.hoisted(() => ({
  value: { consult: false, push_campaigns: false, ready: true, failed: false, refetch: () => {} } as FeaturesState,
}));
vi.mock('@/lib/features', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/features')>()),
  useFeatures: () => flags.value,
  useConsultOn: () => flags.value.consult,
}));
const set = (over: Partial<FeaturesState>) => void (flags.value = { ...flags.value, ...over });

// Every query a screen declares, with whether it may run.
const queries = vi.hoisted(() => ({ seen: [] as { key: readonly unknown[]; enabled: boolean }[] }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (o: { queryKey: readonly unknown[]; enabled?: boolean }) => {
    queries.seen.push({ key: o.queryKey, enabled: o.enabled !== false });
    return { data: undefined, isLoading: false, error: null, refetch: vi.fn(), isRefetching: false };
  },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
const user = vi.hoisted(() => ({ role: 'USER' }));
vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Asha Rao', mobile: '9876543210', role: user.role }, signOut: vi.fn(), signOutEverywhere: vi.fn() }),
}));
vi.mock('@/lib/api', () => ({ api: { delete: vi.fn() }, errorMessage: () => '' }));
vi.mock('@/lib/push-registration', () => ({ clearPushRegistration: vi.fn() }));
const doctorMe = vi.hoisted(() => ({ data: null as null | { id: string } }));
vi.mock('@/hooks/use-doctor-me', () => ({ useDoctorMe: () => ({ isSuccess: true, data: doctorMe.data }) }));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return {
    router: { push: vi.fn(), replace: vi.fn() },
    useLocalSearchParams: () => ({ segment: 'doctors' }),
    // Runs once on mount, like a screen gaining focus.
    useFocusEffect: (fn: () => void) => useEffect(fn, [fn]),
  };
});
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@/components/consult/doctor-card', () => ({ DoctorCard: () => null }));
vi.mock('@/components/ui/pulse-dot', () => ({ PulseDot: () => null }));
vi.mock('@/lib/tests/cart-context', () => ({ useCart: () => ({ cartCount: 0, refreshCart: vi.fn(), addToCart: vi.fn(), getItemCount: () => 0 }) }));
vi.mock('@/hooks/use-server-now', () => ({ useServerNow: () => Date.now() }));
vi.mock('@/components/consult/family-access', async () => {
  const { createElement } = await import('react');
  const { Text } = await import('react-native');
  return { BookedForYouBanner: () => createElement(Text, { testID: 'booked-for-you' }, 'booked') };
});
vi.mock('@/components/tests/package-card', () => ({ PackageCard: () => null }));
vi.mock('@/lib/consult/api', () => ({
  consult: { specialties: vi.fn(), doctors: vi.fn(), bookings: vi.fn(async () => []) },
  friendlyError: () => '',
}));
vi.mock('@/lib/tests/api', () => ({
  addressesApi: { list: vi.fn() },
  catalogApi: { featured: vi.fn(), list: vi.fn(async () => ({ products: [] })), categories: vi.fn(async () => []), search: vi.fn(async () => ({ products: [] })) },
  bookingsApi: { list: vi.fn(async () => []) },
}));

const text = () => document.body.textContent ?? '';
const byLabel = (label: string) => document.querySelector(`[aria-label="${label}"]`);
const consultQueries = () => queries.seen.filter((q) => q.key[0] === 'consult');

beforeEach(() => {
  set({ consult: false, push_campaigns: false });
  queries.seen = [];
  user.role = 'USER';
});
afterEach(cleanup);

describe('Home', () => {
  it('while consult is off: no consult query may run and no consult entry point shows', async () => {
    const { default: Home } = await import('@/app/(tabs)/index');
    await render(<Home />);
    expect(consultQueries().length).toBeGreaterThan(0);
    expect(consultQueries().every((q) => !q.enabled)).toBe(true);
    expect(document.querySelector('[data-testid="service-consult"]')).toBeNull();
    expect(document.querySelector('[data-testid="booked-for-you"]')).toBeNull();
    expect(document.querySelector('[data-testid="quick-Fever"]')).toBeNull();
    expect(document.querySelector('[data-testid="quick-Diabetes"]')).not.toBeNull();
    expect(byLabel('My consultations')).toBeNull();
    expect(text()).not.toContain('Top Doctors');
    expect(document.querySelector('[data-testid="service-tests"]')).not.toBeNull();
  });

  it('with consult on: everything is back', async () => {
    set({ consult: true });
    const { default: Home } = await import('@/app/(tabs)/index');
    await render(<Home />);
    expect(consultQueries().every((q) => q.enabled)).toBe(true);
    expect(document.querySelector('[data-testid="service-consult"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="booked-for-you"]')).not.toBeNull();
    expect(byLabel('My consultations')).not.toBeNull();
    expect(text()).toContain('Top Doctors');
  });
});

describe('Profile', () => {
  const rows = ['Doctor Consultations', 'Health Details', 'Medical Records', 'Vitals', 'Rate DocNow', 'Doctor Practice Area', 'Join as a Doctor'];

  it('hides every consult link and Notifications while both flags are off', async () => {
    const { default: Profile } = await import('@/app/(tabs)/profile');
    await render(<Profile />);
    for (const row of rows) expect(text(), row).not.toContain(row);
    expect(text()).not.toContain('Notifications');
    expect(text()).toContain('Diagnostic Test Bookings');
    expect(document.querySelector('[data-testid="doctor-area-soon"]')).toBeNull();
  });

  it('shows Notifications (offers only) when only push campaigns are on', async () => {
    set({ push_campaigns: true });
    const { default: Profile } = await import('@/app/(tabs)/profile');
    await render(<Profile />);
    expect(byLabel('Notifications. Offers and updates')).not.toBeNull();
    expect(text()).not.toContain('Health Details');
  });

  it('tells a doctor their practice area opens at launch instead of linking to it', async () => {
    user.role = 'DOCTOR';
    const { default: Profile } = await import('@/app/(tabs)/profile');
    await render(<Profile />);
    expect(document.querySelector('[data-testid="doctor-area-soon"]')).not.toBeNull();
    expect(text()).not.toContain('Doctor Practice Area');
  });

  it('shows all consult links with consult on', async () => {
    set({ consult: true });
    const { default: Profile } = await import('@/app/(tabs)/profile');
    await render(<Profile />);
    for (const row of ['Doctor Consultations', 'Health Details', 'Medical Records', 'Vitals', 'Rate DocNow']) {
      expect(text(), row).toContain(row);
    }
    expect(byLabel('Notifications. Medicine reminder times')).not.toBeNull();
    // Joining as a doctor is offered at sign-up, not here.
    expect(text()).not.toContain('Join as a Doctor');
    expect(text()).not.toContain('FOR PRACTITIONERS');
  });

  it('shows the Doctor Practice Area to someone who has applied as a doctor', async () => {
    set({ consult: true });
    doctorMe.data = { id: 'doc-1' };
    try {
      const { default: Profile } = await import('@/app/(tabs)/profile');
      await render(<Profile />);
      expect(text()).toContain('Doctor Practice Area');
    } finally {
      doctorMe.data = null;
    }
  });
});

describe('Records tab', () => {
  it('is lab-only while consult is off: no consultations segment, no consult call', async () => {
    const { consult } = await import('@/lib/consult/api');
    const { default: Records } = await import('@/app/(tabs)/health');
    await render(<Records />);
    expect(text()).not.toContain('Consultations (');
    expect(consult.bookings).not.toHaveBeenCalled();
  });

  it('says a failed load failed, with Try again, instead of "0 consultations"', async () => {
    set({ consult: true, push_campaigns: false });
    const { consult } = await import('@/lib/consult/api');
    vi.mocked(consult.bookings).mockRejectedValue(new Error('timeout'));
    const { default: Records } = await import('@/app/(tabs)/health');
    await render(<Records />);
    expect(text()).not.toContain('Consultations (0)');
    expect(text()).not.toContain('No consultations yet');
    expect(text()).toContain('Lab Tests (0)');
    const retry = byLabel('Try again') as HTMLElement;
    expect(retry).not.toBeNull();
    vi.mocked(consult.bookings).mockResolvedValue([]);
    await act(async () => {
      retry.click();
    });
    await flush();
    expect(text()).toContain('No consultations yet');
    expect(text()).toContain('Consultations (0)');
  });

  it('shows no counts while the first load is still running', async () => {
    set({ consult: true, push_campaigns: false });
    const { consult } = await import('@/lib/consult/api');
    vi.mocked(consult.bookings).mockReturnValue(new Promise(() => {}));
    const { default: Records } = await import('@/app/(tabs)/health');
    await render(<Records />);
    expect(text()).toContain('Loading health records');
    expect(text()).not.toContain('(0)');
    vi.mocked(consult.bookings).mockResolvedValue([]);
  });

  it('lists the latest consultation first', async () => {
    set({ consult: true, push_campaigns: false });
    const { consult } = await import('@/lib/consult/api');
    const row = (id: string, name: string, startsAt: string) =>
      ({ consultationId: id, doctorName: name, specialty: 'GP', status: 'COMPLETED', startsAt, amountPaise: 49900 }) as never;
    vi.mocked(consult.bookings).mockResolvedValue([
      row('a', 'Dr Early', '2026-11-05T10:30:00Z'),
      row('b', 'Dr Late', '2026-11-25T05:30:00Z'),
    ]);
    const { default: Records } = await import('@/app/(tabs)/health');
    await render(<Records />);
    expect(text().indexOf('Dr Late')).toBeGreaterThan(-1);
    expect(text().indexOf('Dr Late')).toBeLessThan(text().indexOf('Dr Early'));
    vi.mocked(consult.bookings).mockResolvedValue([]);
  });
});
