import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { refreshPushToken, registerPushToken, reportOpened } from '@/lib/notifications';
import { cleanup, render } from '@/test-utils/render';
import { useNotifications } from './useNotifications';

const appState = vi.hoisted(() => ({ listeners: [] as ((s: string) => void)[] }));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    currentState: 'active',
    addEventListener: (_: string, fn: (s: string) => void) => {
      appState.listeners.push(fn);
      return { remove: () => (appState.listeners = appState.listeners.filter((l) => l !== fn)) };
    },
  },
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() }, useRootNavigationState: () => ({ key: 'root' }) }));
vi.mock('@/lib/haptics', () => ({ hapticNotify: vi.fn(), NotificationFeedbackType: { Warning: 'w', Success: 's' } }));
const listeners = vi.hoisted(() => ({ response: null as null | ((r: unknown) => void), received: null as null | ((n: unknown) => void) }));
vi.mock('expo-notifications', () => ({
  getLastNotificationResponse: vi.fn(() => null),
  clearLastNotificationResponse: vi.fn(),
  addNotificationResponseReceivedListener: (fn: (r: unknown) => void) => ((listeners.response = fn), { remove: vi.fn() }),
  addNotificationReceivedListener: (fn: (n: unknown) => void) => ((listeners.received = fn), { remove: vi.fn() }),
}));
vi.mock('@/lib/notifications', async () => {
  const links = await vi.importActual<typeof import('@/lib/deep-links')>('@/lib/deep-links');
  return {
    CHANNEL_IDS: { call: 'teleconsult-call', clinical: 'prescriptions-reports', reminders: 'reminders', offers: 'offers', updates: 'updates' },
    channelOf: (n: { request: { content: { data?: { channelId?: string } } } }) => n.request.content.data?.channelId ?? null,
    isCampaignChannel: (c: string | null) => c === 'offers' || c === 'updates',
    clearPushRegistration: vi.fn(async () => {}),
    configureForegroundHandler: vi.fn(),
    setupNotificationChannels: vi.fn(async () => {}),
    registerPushToken: vi.fn(async () => 'unchanged'),
    refreshPushToken: vi.fn(async () => 'unchanged'),
    reportOpened: vi.fn(),
    queryKeysForPush: () => [],
    deepLinkPath: links.deepLinkPath,
    pushTarget: links.pushTarget,
  };
});

const UUID = '3f2b8c1e-9a4d-4b7e-8f61-2c5d9e0a7b13';
const campaign = (url: string, id = 'n1') => ({
  request: { identifier: id, content: { title: '20% off', body: 'Full-body checkup', data: { url, channelId: 'offers', kind: 'campaign', campaignId: 'c1', deliveryId: UUID } } },
});

const seen: { hook: ReturnType<typeof useNotifications> | null } = { hook: null };
const keep = (hook: ReturnType<typeof useNotifications>) => void (seen.hook = hook);
function Harness({ userId, onHook }: { userId: string | null; onHook: typeof keep }) {
  onHook(useNotifications(userId));
  return null;
}
async function mount(userId: string | null = 'u1') {
  const client = new QueryClient();
  await render(
    <QueryClientProvider client={client}>
      <Harness userId={userId} onHook={keep} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  appState.listeners = [];
  seen.hook = null;
});
afterEach(async () => cleanup());

describe('campaign pushes in the app (P14)', () => {
  it('a tap counts the open and opens the linked screen', async () => {
    await mount();
    await act(async () => listeners.response?.({ notification: campaign('docnow://offers') }));
    expect(reportOpened).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: UUID }));
    expect(router.push).toHaveBeenCalledWith('/account/offers');
  });

  it('a link this version does not know opens Home', async () => {
    await mount();
    await act(async () => listeners.response?.({ notification: campaign('docnow://rewards/gold') }));
    expect(router.push).toHaveBeenCalledWith('/');
  });

  it('the tap that started the app counts too', async () => {
    vi.mocked(Notifications.getLastNotificationResponse).mockReturnValueOnce({ notification: campaign('docnow://packages/package_94', 'n9') } as never);
    await mount();
    expect(reportOpened).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/tests/package_94');
  });

  it('in the foreground it shows a short toast; opening the toast counts the open', async () => {
    await mount();
    await act(async () => listeners.received?.(campaign('docnow://wallet')));
    expect(seen.hook?.toast).toMatchObject({ title: '20% off', channel: 'offers', target: { kind: 'wallet' } });
    expect(reportOpened).not.toHaveBeenCalled();
    await act(async () => seen.hook?.openToast());
    expect(reportOpened).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: UUID }));
    expect(router.push).toHaveBeenCalledWith('/account/wallet');
  });

  it('refreshes the token on a real return from the background only, and stops listening on sign-out', async () => {
    await mount();
    expect(registerPushToken).toHaveBeenCalledTimes(1);
    const send = (s: string) => act(async () => appState.listeners.forEach((l) => l(s)));
    // iOS Control Centre: inactive → active is not a return.
    await send('inactive');
    await send('active');
    expect(refreshPushToken).not.toHaveBeenCalled();
    await send('background');
    await send('active');
    expect(refreshPushToken).toHaveBeenCalledWith('u1');
    expect(refreshPushToken).toHaveBeenCalledTimes(1);

    await cleanup();
    expect(appState.listeners).toHaveLength(0);
  });
});
