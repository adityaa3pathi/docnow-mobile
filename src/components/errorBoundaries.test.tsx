/**
 * The ErrorBoundary exports (root, consult payment, shop checkout, tests checkout, family call link):
 * each shows "Something went wrong" with Retry, Retry recovers, and the error goes to Sentry. In
 * checkout, a crash and Retry keep the idempotency key and the saved booking, so paying again can't
 * make a second charge.
 */
import * as Sentry from '@sentry/react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import { Component, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initReporting, resetReportingForTests } from '@/lib/report';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';

// Native modules the route files import; only their ErrorBoundary export is exercised here.
vi.mock('expo-router', () => ({
  Stack: Object.assign(() => null, { Screen: () => null, Protected: () => null }),
  router: { back: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({}),
}));
vi.mock('@expo-google-fonts/inter', () => ({ useFonts: () => [true, null] }));
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(async () => {}), hideAsync: vi.fn(async () => {}) }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => {} } }));
vi.mock('@/components/consult-app-wide', () => ({ ConsultAppWide: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/notifications/notification-toast', () => ({ NotificationToast: () => null }));
vi.mock('@/components/update-gate', () => ({ UpdateGate: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/consult/call-room-view', () => ({ CallRoomView: () => null }));
vi.mock('@/hooks/use-ota-updates', () => ({ useOtaUpdates: vi.fn() }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({}) }));
vi.mock('@/lib/auth', () => ({ AuthProvider: ({ children }: { children: ReactNode }) => children, useAuth: () => ({ user: null }) }));

// AsyncStorage in memory, and a new id each time one is made: a lost key would come back different.
const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => storage.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => void storage.set(k, v)),
    removeItem: vi.fn(async (k: string) => void storage.delete(k)),
    getAllKeys: vi.fn(async () => [...storage.keys()]),
  },
}));
const ids = vi.hoisted(() => ({ n: 0 }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++ids.n}` }));

const ORDER = { items: [{ testCode: 'CBC', patientId: 'p1' }], slotDate: '2026-12-05', addressId: 'addr-1' };
const RELEASE = { dsn: 'https://key@o1.ingest.sentry.io/2', dev: false, test: false, buildProfile: 'production' };

/** expo-router's Try: renders the route's ErrorBoundary on a render error; retry clears it. */
class Try extends Component<{ catch: ComponentType<ErrorBoundaryProps>; children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  retry = async () => this.setState({ error: undefined });
  render() {
    const Fallback = this.props.catch;
    return this.state.error ? <Fallback error={this.state.error} retry={this.retry} /> : this.props.children;
  }
}

/** Throws while armed, like a crash that a fix (here: disarming) gets past on Retry. */
const bomb = { armed: true };
function Screen() {
  if (bomb.armed) throw new Error('render failed');
  return <Text testID="screen">screen</Text>;
}

beforeEach(() => {
  initReporting(RELEASE);
  vi.mocked(Sentry.captureException).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  storage.clear();
  ids.n = 0;
  bomb.armed = true;
});
afterEach(async () => {
  await cleanup();
  resetReportingForTests();
});

const ROUTES: [string, () => Promise<{ ErrorBoundary: ComponentType<ErrorBoundaryProps> }>, string][] = [
  ['root layout', () => import('@/app/_layout'), 'app'],
  ['consult layout (booking and payment)', () => import('@/app/consult/_layout'), 'payment'],
  ['shop layout (cart and checkout)', () => import('@/app/shop/_layout'), 'checkout'],
  ['tests layout (test checkout)', () => import('@/app/tests/_layout'), 'checkout'],
  ['family call link', () => import('@/app/call/[token]'), 'call'],
];

describe.each(ROUTES)('ErrorBoundary of the %s', (_name, load, area) => {
  it('shows "Something went wrong", reports the error, and Retry recovers', async () => {
    const { ErrorBoundary } = await load();
    const view = await render(
      <Try catch={ErrorBoundary}>
        <Screen />
      </Try>,
    );

    const fallback = view.getByTestId(`error-fallback-${area}`);
    expect(fallback.textContent).toContain('Something went wrong');
    expect(view.queryByTestId('error-retry')).not.toBeNull();
    expect(view.queryByTestId('screen')).toBeNull();

    await flush();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect((vi.mocked(Sentry.captureException).mock.calls[0][0] as Error).message).toBe('render failed');

    bomb.armed = false;
    await view.press('error-retry');
    expect(view.queryByTestId('screen')).not.toBeNull();
    expect(view.queryByTestId(`error-fallback-${area}`)).toBeNull();
    // Recovering does not report again.
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});

describe('checkout fallback', () => {
  it('keeps the idempotency key and the saved booking, so Pay after Retry reuses the same booking', async () => {
    const { ErrorBoundary } = await import('@/app/shop/_layout');
    const { keyForCheckout } = await import('@/lib/checkout/store');
    const { saveActiveBooking, loadActiveBooking, keyFor } = await import('@/lib/consult/store');
    const seen: string[] = [];

    /** A checkout that takes its key (as Pay does), saves its booking, then crashes once. */
    function Checkout() {
      const [key, setKey] = useState<string | null>(null);
      useEffect(() => {
        void (async () => {
          const k = await keyForCheckout('cart-1', 'slot-1', ORDER);
          await saveActiveBooking({ id: 'bk-1', slotId: 'slot-1', patientId: 'p-1', userId: 'u-1' });
          seen.push(k);
          setKey(k);
        })();
      }, []);
      if (key && bomb.armed) throw new Error('checkout render failed');
      return <Text testID="screen">{key}</Text>;
    }

    const consultKey = await keyFor('slot-1', 'p-1');
    const view = await render(
      <Try catch={ErrorBoundary}>
        <Checkout />
      </Try>,
    );
    await waitFor(() => expect(view.queryByTestId('error-fallback-checkout')).not.toBeNull());

    bomb.armed = false;
    await view.press('error-retry');
    await waitFor(() => expect(seen).toHaveLength(2));

    expect(seen[1]).toBe(seen[0]);
    expect(await keyForCheckout('cart-1', 'slot-1', ORDER)).toBe(seen[0]);
    expect(await keyFor('slot-1', 'p-1')).toBe(consultKey);
    expect(await loadActiveBooking()).toEqual({ id: 'bk-1', slotId: 'slot-1', patientId: 'p-1', userId: 'u-1' });
  });
});
