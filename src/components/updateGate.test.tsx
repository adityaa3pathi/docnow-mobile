/** Forced update: the "Please update" screen replaces the app only when the server says this build is too old. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { Linking, Platform, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UpdateGate } from '@/components/update-gate';
import { api } from '@/lib/api';
import { cleanup, flush, render, waitFor } from '@/test-utils/render';

const active = vi.hoisted(() => ({ onReturn: undefined as undefined | (() => void) }));
vi.mock('@/hooks/use-app-active', () => ({
  useAppActive: (fn?: () => void) => {
    active.onReturn = fn;
    return true;
  },
}));
vi.mock('expo-splash-screen', () => ({ hideAsync: vi.fn().mockResolvedValue(undefined) }));

const answer = (android: string | null, storeUrl: string | null = 'https://play.google.com/store/apps/details?id=in.docnow.app') => ({
  data: { minSupportedVersion: { ios: null, android }, storeUrl: { ios: null, android: storeUrl } },
});

const realOS = Platform.OS;
let client: QueryClient;

beforeEach(() => {
  (Platform as { OS: string }).OS = 'android';
  client = new QueryClient();
});
afterEach(async () => {
  await cleanup();
  (Platform as { OS: string }).OS = realOS;
  client.clear();
});

const mount = () =>
  render(
    <QueryClientProvider client={client}>
      <UpdateGate>
        <Text testID="app">app</Text>
      </UpdateGate>
    </QueryClientProvider>,
  );

describe('UpdateGate', () => {
  it('shows the app while the check is running', async () => {
    vi.spyOn(api, 'get').mockReturnValue(new Promise(() => {}));
    const view = await mount();
    expect(view.queryByTestId('app')).not.toBeNull();
    expect(view.queryByTestId('update-required')).toBeNull();
  });

  it('shows the app when this build meets the minimum', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(answer('1.2.0'));
    const view = await mount();
    await flush();
    expect(get).toHaveBeenCalledWith('/api/app-config', expect.anything());
    expect(view.queryByTestId('app')).not.toBeNull();
  });

  it('blocks a build below the minimum and opens the store', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(answer('1.3.0'));
    const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const view = await mount();
    await waitFor(() => expect(view.queryByTestId('update-required')).not.toBeNull());
    expect(view.queryByTestId('app')).toBeNull();
    await view.press('update-open-store');
    expect(open).toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=in.docnow.app');
  });

  it('lets the person in when the server cannot be reached', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new Error('Network Error'));
    const view = await mount();
    await flush();
    expect(view.queryByTestId('app')).not.toBeNull();
  });

  it('asks again on a return to the foreground and blocks once the minimum is raised', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(answer(null));
    const view = await mount();
    await flush();
    expect(view.queryByTestId('app')).not.toBeNull();

    get.mockResolvedValue(answer('1.3.0'));
    await act(async () => active.onReturn?.());
    await waitFor(() => expect(view.queryByTestId('update-required')).not.toBeNull());
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('lets the person back in when "Check again" finds the minimum lowered', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(answer('1.3.0'));
    const view = await mount();
    await waitFor(() => expect(view.queryByTestId('update-required')).not.toBeNull());

    get.mockResolvedValue(answer('1.2.0'));
    await view.press('update-check-again');
    await waitFor(() => expect(view.queryByTestId('app')).not.toBeNull());
  });
});
