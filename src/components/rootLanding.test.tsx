/**
 * Where the app opens. Signed out, expo-router sends a guarded screen to its group's `redirectTo`; with
 * none it picks the first unguarded route in FILE-NAME order (call, info, login), which opened the app
 * on Help on a real phone. So the guards must say where to go, whatever order the screens are written in.
 */
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, flush, render } from '@/test-utils/render';

type Group = { guard: boolean; redirectTo?: string; screens: string[] };
const screens = vi.hoisted(() => [] as string[]);
const groups = vi.hoisted(() => [] as { guard: boolean; redirectTo?: string; screens: string[] }[]);
const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock('expo-router', () => {
  const Stack = ({ children }: { children?: ReactNode }) => children;
  const Screen = ({ name }: { name: string }) => {
    screens.push(name);
    return null;
  };
  // Like expo-router: every screen stays registered; the group records its guard and where it redirects.
  const Protected = ({ guard, redirectTo, children }: { guard: boolean; redirectTo?: string; children?: ReactNode }) => {
    const group = { guard, redirectTo, screens: [] as string[] };
    groups.push(group);
    const names = (Array.isArray(children) ? children : [children]).map((c: any) => c?.props?.name).filter(Boolean);
    group.screens.push(...names);
    return children;
  };
  return { Stack: Object.assign(Stack, { Screen, Protected }), router: { back: vi.fn(), replace: vi.fn() }, useLocalSearchParams: () => ({}) };
});
vi.mock('@expo-google-fonts/inter', () => ({ useFonts: () => [true, null], Inter_400Regular: 1, Inter_500Medium: 1, Inter_600SemiBold: 1, Inter_700Bold: 1 }));
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(async () => {}), hideAsync: vi.fn(async () => {}) }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => {} } }));
vi.mock('@/components/consult-app-wide', () => ({ ConsultAppWide: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/notifications/notification-toast', () => ({ NotificationToast: () => null }));
vi.mock('@/components/update-gate', () => ({ UpdateGate: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/hooks/use-ota-updates', () => ({ useOtaUpdates: vi.fn() }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({}) }));
vi.mock('@/lib/features', () => ({ FeaturesProvider: ({ children }: { children: ReactNode }) => children, useConsultOn: () => false }));
vi.mock('@/lib/location/context', () => ({ LocationProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/lib/tests/cart-context', () => ({ CartProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), apiConfigured: true }));
vi.mock('@/lib/auth', () => ({ AuthProvider: ({ children }: { children: ReactNode }) => children, useAuth: () => ({ ...auth, loading: false, offline: false, retry: vi.fn() }) }));

afterEach(async () => {
  await cleanup();
  screens.length = 0;
  groups.length = 0;
});

async function guards(): Promise<Group[]> {
  const { default: RootLayout } = await import('@/app/_layout');
  await render(<RootLayout />);
  await flush();
  return groups;
}
const groupOf = (all: Group[], screen: string) => all.find((g) => g.screens.includes(screen));

describe('root landing screen', () => {
  it('signed out: the app screens are guarded and redirect to Login, and Login is open', async () => {
    auth.user = null;
    const all = await guards();
    expect(groupOf(all, '(tabs)')).toMatchObject({ guard: false, redirectTo: '/login' });
    expect(groupOf(all, 'login')).toMatchObject({ guard: true });
  });

  it('signed in: the app screens are open and Login redirects home', async () => {
    auth.user = { id: 'u1' };
    const all = await guards();
    expect(groupOf(all, '(tabs)')).toMatchObject({ guard: true });
    expect(groupOf(all, 'login')).toMatchObject({ guard: false, redirectTo: '/' });
  });

  it('every guarded group says where to go (never falls back to file-name order)', async () => {
    auth.user = null;
    const all = await guards();
    expect(all.length).toBeGreaterThan(0);
    for (const g of all) expect(g.redirectTo, `group with ${g.screens.join(', ')}`).toBeTruthy();
  });
});
