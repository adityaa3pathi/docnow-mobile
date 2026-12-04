/**
 * Dark launch of consult in the app: what a person sees and calls while `consult` and
 * `push_campaigns` are off for them (everyone but testers before launch), and that switching
 * them on brings everything back.
 */
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { consult as consultApi, doctor as doctorApi } from '@/lib/consult/api';
import { deepLinkPath, parseDeepLink, pushTarget } from '@/lib/deep-links';
import type { FeaturesState } from '@/lib/features';
import { cleanup, render } from '@/test-utils/render';

const flags = vi.hoisted(() => ({
  value: { consult: false, push_campaigns: false, ready: true, failed: false, refetch: () => {} } as FeaturesState,
}));
vi.mock('@/lib/features', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/features')>()),
  useFeatures: () => flags.value,
  useConsultOn: () => flags.value.consult,
}));
const set = (over: Partial<FeaturesState>) => void (flags.value = { ...flags.value, ...over });

// Layouts render a probe for each navigator so the tests see what mounts and with which options.
const tabs = vi.hoisted(() => ({ screens: {} as Record<string, { href?: unknown }> }));
vi.mock('expo-router', async () => {
  const { createElement } = await import('react');
  const { Text } = await import('react-native');
  // A navigator with a screenLayout renders one probe screen through it, as each route would be.
  const Navigator = ({ children, screenLayout }: { children?: ReactNode; screenLayout?: (p: { children: ReactNode }) => ReactNode }) =>
    createElement(Text, { testID: 'navigator' }, (screenLayout ? screenLayout({ children: createElement(Text, { testID: 'screen' }, 'screen') }) : children) as never);
  const Screen = () => null;
  const Protected = ({ children }: { children?: ReactNode }) => children;
  const TabScreen = ({ name, options }: { name: string; options?: { href?: unknown } }) => {
    tabs.screens[name] = options ?? {};
    return null;
  };
  return {
    router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useFocusEffect: () => {},
    Stack: Object.assign(Navigator, { Screen, Protected }),
    Tabs: Object.assign(Navigator, { Screen: TabScreen }),
  };
});

vi.mock('@/lib/consult/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/consult/api')>();
  return {
    ...real,
    consult: { ...real.consult, notificationPreferences: vi.fn(async () => new Promise(() => {})) },
    doctor: { ...real.doctor, me: vi.fn(async () => null), instantState: vi.fn(async () => new Promise(() => {})) },
  };
});
vi.mock('@/lib/consult/time', () => ({ serverNow: () => Date.now(), recordServerDate: () => {} }));
vi.mock('@/hooks/use-resume-booking', () => ({ useResumeBooking: vi.fn() }));
vi.mock('@/lib/allergy-prompt', () => ({ allergyPromptDue: vi.fn(async () => false), clearAllergyPrompt: vi.fn() }));
vi.mock('@/lib/cart', () => ({ useCart: () => ({ cart: null, count: 0 }), useCartCount: () => 0 }));
vi.mock('@/components/notifications/campaign-settings', async () => {
  const { createElement } = await import('react');
  const { Text } = await import('react-native');
  return { CampaignSettings: () => createElement(Text, { testID: 'campaign-settings' }, 'offers') };
});

// Native modules the real screens import; their screens are never mounted while gated anyway.
vi.mock('@/components/notifications/notification-prompt', () => ({ NotificationPrompt: () => null }));
vi.mock('@/components/ui/light-status-bar', () => ({ LightStatusBar: () => null }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null, DateTimePickerAndroid: { open: vi.fn() } }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Asha', mobile: '9876543210', role: 'USER' } }) }));

const appActive = vi.hoisted(() => ({ onReturn: undefined as undefined | (() => void) }));
vi.mock('@/hooks/use-app-active', () => ({
  useAppActive: (fn?: () => void) => {
    appActive.onReturn = fn;
    return true;
  },
}));

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const withQuery = (ui: ReactNode) => <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>;
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

beforeEach(() => {
  set({ consult: false, push_campaigns: false, ready: true, failed: false });
  tabs.screens = {};
  vi.mocked(router.replace).mockClear();
  vi.mocked(doctorApi.me).mockClear();
  vi.mocked(doctorApi.instantState).mockClear();
  vi.mocked(consultApi.notificationPreferences).mockClear();
});
afterEach(cleanup);

describe('FeatureGate', () => {
  it('shows the screen when the flag is on, Not available when off', async () => {
    const { FeatureGate } = await import('@/components/feature-gate');
    set({ consult: true });
    await render(<FeatureGate features="consult"><>inside</></FeatureGate>);
    expect(text()).toContain('inside');
    await cleanup();

    set({ consult: false });
    await render(<FeatureGate features="consult"><>inside</></FeatureGate>);
    expect(text()).not.toContain('inside');
    expect($('feature-not-available')).not.toBeNull();
    await act(async () => $('feature-go-home')!.click());
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('waits (no Not available flash) until the first answer, and offers a retry when it failed', async () => {
    const { FeatureGate } = await import('@/components/feature-gate');
    set({ ready: false });
    await render(<FeatureGate features="consult"><>inside</></FeatureGate>);
    expect($('feature-not-available')).toBeNull();
    expect(document.querySelector('[aria-label="Loading"]')).not.toBeNull();
    await cleanup();

    const refetch = vi.fn();
    set({ ready: true, failed: true, refetch });
    await render(<FeatureGate features="consult"><>inside</></FeatureGate>);
    await act(async () => $('feature-retry')!.click());
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('opens for any one of several flags', async () => {
    const { FeatureGate } = await import('@/components/feature-gate');
    set({ push_campaigns: true });
    await render(<FeatureGate features={['consult', 'push_campaigns']}><>inside</></FeatureGate>);
    expect(text()).toContain('inside');
  });
});

describe('deep links and push taps into consult', () => {
  const consultLinks = [
    'docnow://consult/room/abc-1',
    'docnow://consult/review/abc-1',
    'docnow://consult/follow-up/abc-1',
    'docnow://consult/medicines/abc-1',
    'docnow://records/prescription/abc-1',
    'docnow://consult/now',
    'docnow://consult',
    'docnow://doctor',
    'docnow://doctor/consultations/abc-1',
  ];

  it('every consult and doctor link opens a route behind the consult gate', () => {
    for (const url of consultLinks) {
      const path = deepLinkPath(parseDeepLink(url)!);
      // /consult/* and /doctor/* are gated in their layouts; /doctors is the gated Consult tab.
      expect(path, url).toMatch(/^\/(consult\/|doctor($|\/)|doctors$)/);
    }
    // A consult push tap uses the same mapping.
    expect(deepLinkPath(pushTarget({ url: 'docnow://consult/room/abc-1', kind: 'CALL_STARTING' })!)).toBe('/consult/booking/abc-1?join=1');
  });

  it('the consult stack stays mounted but each screen is Not available while off', async () => {
    const { default: ConsultLayout } = await import('@/app/consult/_layout');
    await render(<ConsultLayout />);
    // The navigator stays, so a cold-start link keeps its route while flags load.
    expect($('navigator')).not.toBeNull();
    expect($('feature-not-available')).not.toBeNull();
    expect($('screen')).toBeNull();
    await cleanup();

    set({ ready: false });
    await render(<ConsultLayout />);
    expect($('navigator')).not.toBeNull();
    expect($('feature-not-available')).toBeNull();
    expect($('screen')).toBeNull();
    await cleanup();

    set({ consult: true, ready: true });
    await render(<ConsultLayout />);
    expect($('screen')).not.toBeNull();
  });

  it("the doctor area shows Not available while off, without asking the doctor API", async () => {
    const { default: DoctorLayout } = await import('@/app/doctor/_layout');
    await render(withQuery(<DoctorLayout />));
    await settle();
    expect($('feature-not-available')).not.toBeNull();
    expect($('screen')).toBeNull();
    expect(doctorApi.me).not.toHaveBeenCalled();
  });

  it('the Consult tab screen (docnow://consult) is gated too', async () => {
    const { default: DoctorsTab } = await import('@/app/(tabs)/doctors');
    await render(withQuery(<DoctorsTab />));
    expect($('feature-not-available')).not.toBeNull();
  });
});

describe('tabs', () => {
  it('hide Consult and Practice while consult is off, even for an approved doctor', async () => {
    vi.mocked(doctorApi.me).mockResolvedValue({ status: 'APPROVED' } as never);
    const { default: TabsLayout } = await import('@/app/(tabs)/_layout');
    await render(withQuery(<TabsLayout />));
    await settle();
    expect(tabs.screens.doctors?.href).toBeNull();
    expect(tabs.screens.practice?.href).toBeNull();
    expect(doctorApi.me).not.toHaveBeenCalled();
    // Coming back to the front must not ask either (refetch() would ignore `enabled`).
    await act(async () => appActive.onReturn?.());
    expect(doctorApi.me).not.toHaveBeenCalled();
  });

  it('show them again once consult is on', async () => {
    vi.mocked(doctorApi.me).mockResolvedValue({ status: 'APPROVED' } as never);
    set({ consult: true });
    const { default: TabsLayout } = await import('@/app/(tabs)/_layout');
    await render(withQuery(<TabsLayout />));
    await settle();
    expect(tabs.screens.doctors?.href).toBeUndefined();
    expect(tabs.screens.practice?.href).toBeUndefined();
  });
});

describe('app-wide consult pollers', () => {
  it('neither resume a booking, ask about allergies, nor run the instant desk while consult is off', async () => {
    const { useResumeBooking } = await import('@/hooks/use-resume-booking');
    const { allergyPromptDue } = await import('@/lib/allergy-prompt');
    vi.mocked(doctorApi.me).mockResolvedValue({ status: 'APPROVED' } as never);
    const { ConsultAppWide } = await import('@/components/consult-app-wide');
    await render(withQuery(<ConsultAppWide userId="doc-1"><>app</></ConsultAppWide>));
    await settle();
    expect(text()).toContain('app');
    expect(useResumeBooking).not.toHaveBeenCalled();
    expect(allergyPromptDue).not.toHaveBeenCalled();
    expect(doctorApi.me).not.toHaveBeenCalled();
    expect(doctorApi.instantState).not.toHaveBeenCalled();
  });

  it('run for an approved doctor once consult is on', async () => {
    const { useResumeBooking } = await import('@/hooks/use-resume-booking');
    const { allergyPromptDue } = await import('@/lib/allergy-prompt');
    vi.mocked(doctorApi.me).mockResolvedValue({ status: 'APPROVED' } as never);
    set({ consult: true });
    const { ConsultAppWide } = await import('@/components/consult-app-wide');
    await render(withQuery(<ConsultAppWide userId="doc-1"><>app</></ConsultAppWide>));
    await settle();
    expect(useResumeBooking).toHaveBeenCalled();
    expect(allergyPromptDue).toHaveBeenCalled();
    expect(doctorApi.instantState).toHaveBeenCalled();
  });
});

describe('Profile › Notifications', () => {
  async function open() {
    const { default: NotificationsScreen } = await import('@/app/account/notifications');
    await render(withQuery(<NotificationsScreen />));
    await settle();
  }

  it('is Not available when both flags are off (its API 404s)', async () => {
    await open();
    expect($('feature-not-available')).not.toBeNull();
    expect(consultApi.notificationPreferences).not.toHaveBeenCalled();
  });

  it('shows only the offers part when only push campaigns are on', async () => {
    set({ push_campaigns: true });
    await open();
    expect($('campaign-settings')).not.toBeNull();
    expect(consultApi.notificationPreferences).not.toHaveBeenCalled();
  });

  it('shows only the reminders part when only consult is on', async () => {
    set({ consult: true });
    await open();
    expect($('campaign-settings')).toBeNull();
    expect(consultApi.notificationPreferences).toHaveBeenCalled();
  });

  it('shows both when both are on', async () => {
    set({ consult: true, push_campaigns: true });
    await open();
    expect($('campaign-settings')).not.toBeNull();
    expect(consultApi.notificationPreferences).toHaveBeenCalled();
  });

  it('the offers page needs push campaigns', async () => {
    const { default: OffersScreen } = await import('@/app/account/offers');
    await render(withQuery(<OffersScreen />));
    expect($('feature-not-available')).not.toBeNull();
  });
});

describe('Profile consult links', () => {
  it.each(['health', 'records', 'vitals', 'rate'])('/account/%s is Not available while consult is off', async (page) => {
    const mod = await import(`@/app/account/${page}.tsx`);
    await render(withQuery(<mod.default />));
    expect($('feature-not-available')).not.toBeNull();
  });
});
