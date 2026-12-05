/**
 * Where the app opens. expo-router opens the first screen the guards leave available, so a signed-out
 * phone (first launch, or right after signing out) must land on Login, not on the Help page.
 */
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, flush, render } from '@/test-utils/render';

const screens = vi.hoisted(() => [] as string[]);
const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock('expo-router', () => {
  const Stack = ({ children }: { children?: ReactNode }) => children;
  const Screen = ({ name }: { name: string }) => {
    screens.push(name);
    return null;
  };
  const Protected = ({ guard, children }: { guard: boolean; children?: ReactNode }) => (guard ? children : null);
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
vi.mock('@/lib/features', () => ({ FeaturesProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/lib/location/context', () => ({ LocationProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/lib/tests/cart-context', () => ({ CartProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), apiConfigured: true }));
vi.mock('@/lib/auth', () => ({ AuthProvider: ({ children }: { children: ReactNode }) => children, useAuth: () => ({ ...auth, loading: false, offline: false, retry: vi.fn() }) }));

afterEach(async () => {
  await cleanup();
  screens.length = 0;
});

async function landing() {
  const { default: RootLayout } = await import('@/app/_layout');
  await render(<RootLayout />);
  await flush();
  return screens[0];
}

describe('root landing screen', () => {
  it('opens on Login when signed out', async () => {
    auth.user = null;
    expect(await landing()).toBe('login');
  });

  it('opens on the tabs when signed in', async () => {
    auth.user = { id: 'u1' };
    expect(await landing()).toBe('(tabs)');
  });
});
