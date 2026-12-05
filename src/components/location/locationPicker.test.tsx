/**
 * The full-screen map (address S1): the bottom card names the pinned spot 300 ms after the map rests,
 * shows whether we collect there and only then allows Confirm; location denied / GPS off / offline
 * states; and the hand-off that returns the confirmed spot to whoever opened the map.
 */
import { onlineManager } from '@tanstack/react-query';
import { act, forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, flush, render, waitFor } from '@/test-utils/render';

const api = vi.hoisted(() => ({ reverse: vi.fn(), serviceability: vi.fn(), search: vi.fn(), place: vi.fn() }));
const phone = vi.hoisted(() => ({
  requestForegroundPermissionsAsync: vi.fn(),
  hasServicesEnabledAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  enableNetworkProviderAsync: vi.fn(),
  reverseGeocodeAsync: vi.fn(),
}));
const nav = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
const map = vi.hoisted(() => ({
  props: null as null | {
    onRegionChange: (region?: { latitude: number; longitude: number }, details?: { isGesture?: boolean }) => void;
    onRegionChangeComplete: (r: { latitude: number; longitude: number }) => void;
    showsUserLocation: boolean;
  },
  animateToRegion: vi.fn(),
}));

vi.mock('expo-crypto', () => ({ randomUUID: () => 'session-1' }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-router', () => ({ router: nav }));
vi.mock('expo-location', () => ({ ...phone, Accuracy: { Balanced: 3 } }));
vi.mock('@/lib/checkout/api', async (orig) => {
  const real = await orig<typeof import('@/lib/checkout/api')>();
  return { ...real, location: { ...real.location, ...api } };
});
vi.mock('react-native-maps', () => ({
  PROVIDER_DEFAULT: undefined,
  default: forwardRef(function FakeMap(props: NonNullable<typeof map.props>, ref) {
    useImperativeHandle(ref, () => ({ animateToRegion: map.animateToRegion }));
    map.props = props;
    return <span data-testid="map" />;
  }),
}));

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const confirmButton = () => byLabel('Confirm location')!;
const disabled = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true';

const home = { latitude: 28.44, longitude: 77.05 };
const named = { formattedAddress: 'Block D, Sector 46, Gurugram, Haryana 122003, India', city: 'Gurugram', pincode: '122003' };
const serves = { data: { zone_id: 7 } };

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(phone).forEach((f) => f.mockReset());
  nav.push.mockReset();
  nav.back.mockReset();
  map.props = null;
  map.animateToRegion.mockReset();
  onlineManager.setOnline(true);
  phone.requestForegroundPermissionsAsync.mockResolvedValue({ status: 'granted', canAskAgain: true });
  phone.hasServicesEnabledAsync.mockResolvedValue(true);
  phone.getCurrentPositionAsync.mockResolvedValue({ coords: home });
  phone.reverseGeocodeAsync.mockResolvedValue([]);
  api.reverse.mockResolvedValue(named);
  api.serviceability.mockResolvedValue(serves);
});
afterEach(async () => {
  await cleanup();
  const { finishPick } = await import('@/lib/checkout/pick-request');
  finishPick(null);
});

describe('pin card text', () => {
  it('bolds the first part of the address and keeps a bare house number with its street', async () => {
    const { splitPlace } = await import('@/lib/checkout/pin');
    expect(splitPlace(named.formattedAddress)).toEqual({ title: 'Block D', detail: 'Sector 46, Gurugram, Haryana 122003' });
    expect(splitPlace('12, MG Road, Jaipur, Rajasthan')).toEqual({ title: '12, MG Road', detail: 'Jaipur, Rajasthan' });
    expect(splitPlace('Jaipur')).toEqual({ title: 'Jaipur', detail: '' });
    expect(splitPlace('')).toEqual({ title: '', detail: '' });
  });

  it('a turned-down spot is never confirmable; one we could not name or check is', async () => {
    const { canConfirm, serviceLine } = await import('@/lib/checkout/pin');
    const place = { formattedAddress: 'X', city: 'Y', pincode: '122003' };
    expect(canConfirm({ phase: 'named', place, service: 'no' })).toBe(false);
    for (const service of ['yes', 'no-pincode', 'error'] as const) expect(canConfirm({ phase: 'named', place, service })).toBe(true);
    expect(canConfirm({ phase: 'unnamed' })).toBe(true);
    expect(canConfirm({ phase: 'loading' })).toBe(false);
    expect(canConfirm({ phase: 'offline' })).toBe(false);
    expect(serviceLine({ phase: 'named', place, service: 'yes' })).toMatchObject({ tone: 'ok', text: 'Home collection available' });
    expect(serviceLine({ phase: 'named', place, service: 'no' })).toMatchObject({ tone: 'bad', text: "We don't collect here yet" });
    expect(serviceLine({ phase: 'named', place, service: 'error' })).toMatchObject({ retry: true });
    expect(serviceLine({ phase: 'loading' })).toBeNull();
  });
});

describe('pickLocation', () => {
  it('opens the map route and settles once with the confirmed spot', async () => {
    const { finishPick, openPick, pickLocation } = await import('@/lib/checkout/pick-request');
    const asked = pickLocation({ point: home });
    expect(nav.push).toHaveBeenCalledWith('/location/pick');
    expect(openPick()?.start).toEqual({ point: home });
    const spot = { ...home, place: { formattedAddress: 'X', city: 'Y', pincode: '122003' } };
    finishPick(spot);
    finishPick(null);
    await expect(asked).resolves.toEqual(spot);
    expect(openPick()).toBeNull();
  });

  it('a closing screen cancels only its own request, never a newer one', async () => {
    const { cancelPick, finishPick, openPick, pickLocation } = await import('@/lib/checkout/pick-request');
    const first = pickLocation();
    const old = openPick();
    const second = pickLocation();
    await expect(first).resolves.toBeNull();
    cancelPick(old);
    expect(openPick()).not.toBeNull();
    const spot = { ...home, place: { formattedAddress: 'X', city: 'Y', pincode: '122003' } };
    finishPick(spot);
    await expect(second).resolves.toEqual(spot);
  });

  it('a second open answers the first with null', async () => {
    const { finishPick, pickLocation } = await import('@/lib/checkout/pick-request');
    const first = pickLocation();
    const second = pickLocation();
    await expect(first).resolves.toBeNull();
    finishPick(null);
    await expect(second).resolves.toBeNull();
  });
});

describe('LocationPickerScreen', () => {
  async function open(point: { latitude: number; longitude: number } | null = home) {
    const { pickLocation } = await import('@/lib/checkout/pick-request');
    const asked = pickLocation({ point });
    const { LocationPickerScreen } = await import('./location-picker-screen');
    await render(<LocationPickerScreen />);
    // Wrapped: an async function returning the promise itself would wait for the pick to settle.
    return { asked };
  }
  /** Opening waits a turn, the lookup 300 ms, then two server replies. */
  const settle = async () => {
    await wait(350);
    await flush();
  };

  it('shows a shimmer, then the place name, address and "Home collection available"', async () => {
    await open();
    expect(byLabel('Finding the address')).not.toBeNull();
    expect(disabled(confirmButton())).toBe(true);
    await settle();
    expect(api.reverse).toHaveBeenCalledWith(28.44, 77.05);
    expect(api.serviceability).toHaveBeenCalledWith('28.44', '77.05', '122003');
    expect(text()).toContain('Block D');
    expect(text()).toContain('Sector 46, Gurugram, Haryana 122003');
    expect(text()).toContain('Home collection available');
    expect(text()).toContain('Sample will be collected here');
    expect(disabled(confirmButton())).toBe(false);
  });

  it('Confirm returns the pinned spot and its place, and goes back', async () => {
    const { asked } = await open();
    await settle();
    await act(async () => confirmButton().click());
    await expect(asked).resolves.toEqual({ ...home, place: { formattedAddress: named.formattedAddress, city: 'Gurugram', pincode: '122003' } });
    expect(nav.back).toHaveBeenCalled();
  });

  it('dragging lifts the pin and names only where the map comes to rest, 300 ms later', async () => {
    await open();
    await settle();
    api.reverse.mockClear();
    await act(async () => map.props!.onRegionChange());
    expect(byLabel('Finding the address')).not.toBeNull();
    expect(text()).not.toContain('Sample will be collected here');
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 28.5, longitude: 77.1 }));
    await act(async () => map.props!.onRegionChange());
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 28.6, longitude: 77.2 }));
    await wait(200);
    expect(api.reverse).not.toHaveBeenCalled();
    await settle();
    expect(api.reverse).toHaveBeenCalledTimes(1);
    expect(api.reverse).toHaveBeenCalledWith(28.6, 77.2);
    expect(text()).toContain('Sample will be collected here');
  });

  it('a spot we do not serve says so in red and keeps Confirm off', async () => {
    api.serviceability.mockResolvedValue({ data: { zone_id: null } });
    await open();
    await settle();
    expect(text()).toContain("We don't collect here yet");
    expect(disabled(confirmButton())).toBe(true);
  });

  it('a failed check offers Try again (and still lets you confirm), which asks again', async () => {
    api.serviceability.mockRejectedValueOnce(new Error('500'));
    await open();
    await settle();
    expect(text()).toContain('We could not check this area.');
    expect(disabled(confirmButton())).toBe(false);
    await act(async () => byLabel('Try again')!.click());
    await settle();
    expect(text()).toContain('Home collection available');
  });

  it('no pincode here: says it can be added next, and Confirm hands over the place without one', async () => {
    api.reverse.mockResolvedValue({ formattedAddress: 'Somewhere, Gurugram', city: 'Gurugram', pincode: null });
    phone.reverseGeocodeAsync.mockResolvedValue([]);
    const { asked } = await open();
    await settle();
    expect(text()).toContain('You can add it on the next step');
    expect(api.serviceability).not.toHaveBeenCalled();
    await act(async () => confirmButton().click());
    await expect(asked).resolves.toMatchObject({ place: { city: 'Gurugram', pincode: '' } });
  });

  it('a search pick names the spot once, and its glide does not ask again', async () => {
    api.search.mockResolvedValue([{ placeId: 'p1', title: 'Green Valley', subtitle: 'Sector 45, Gurugram' }]);
    api.place.mockResolvedValue({ latitude: 28.5, longitude: 77.1, formattedAddress: 'Green Valley, Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' });
    await open();
    await settle();
    api.reverse.mockClear();
    api.serviceability.mockClear();
    const input = byLabel('Search for your address') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'green valley');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(400);
    await flush();
    await act(async () => byLabel('Green Valley, Sector 45, Gurugram')!.click());
    await flush();
    expect(map.animateToRegion).toHaveBeenCalledWith(expect.objectContaining({ latitude: 28.5, longitude: 77.1 }), expect.any(Number));
    // The glide: starts, then rests on the pick.
    await act(async () => map.props!.onRegionChange());
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 28.5, longitude: 77.1 }));
    await settle();
    expect(api.reverse).not.toHaveBeenCalled();
    expect(api.serviceability).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Green Valley');
    expect(text()).toContain('Home collection available');
  });

  it('opened without a spot, it finds the phone and shows the blue dot', async () => {
    await open(null);
    await settle();
    await waitFor(() => expect(map.animateToRegion).toHaveBeenCalledWith(expect.objectContaining(home), expect.any(Number)));
    expect(map.props!.showsUserLocation).toBe(true);
    expect(api.reverse).toHaveBeenCalledWith(28.44, 77.05);
  });

  it('while finding the phone, the map settling on the fallback spot is not named', async () => {
    let found!: (v: { coords: typeof home }) => void;
    phone.getCurrentPositionAsync.mockReturnValueOnce(new Promise((r) => { found = r; }));
    await open(null);
    await wait(5);
    // Android's first layout: not a gesture, lands a little off the fallback centre.
    await act(async () => map.props!.onRegionChange({ latitude: 26.9134, longitude: 75.7883 }, { isGesture: false }));
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 26.9134, longitude: 75.7883 }));
    await settle();
    expect(api.reverse).not.toHaveBeenCalled();
    expect(api.serviceability).not.toHaveBeenCalled();
    await act(async () => found({ coords: home }));
    await settle();
    expect(api.reverse).toHaveBeenCalledTimes(1);
    expect(api.reverse).toHaveBeenCalledWith(28.44, 77.05);
  });

  it('a spot dragged to while locating is named and kept when the phone is found', async () => {
    let found!: (v: { coords: typeof home }) => void;
    phone.getCurrentPositionAsync.mockReturnValueOnce(new Promise((r) => { found = r; }));
    await open(null);
    await wait(5);
    await act(async () => map.props!.onRegionChange({ latitude: 27, longitude: 75.8 }, { isGesture: true }));
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 27.1, longitude: 75.9 }));
    await settle();
    expect(api.reverse).toHaveBeenCalledWith(27.1, 75.9);
    // Their spot is final, so it can be confirmed while the phone is still being found.
    expect(disabled(confirmButton())).toBe(false);
    map.animateToRegion.mockClear();
    await act(async () => found({ coords: home }));
    await settle();
    expect(map.animateToRegion).not.toHaveBeenCalled();
    expect(map.props!.showsUserLocation).toBe(true);
    expect(api.reverse).toHaveBeenCalledTimes(1);
  });

  it('a search pick made while locating keeps its name when the locate fails', async () => {
    let failed!: (e: Error) => void;
    phone.getCurrentPositionAsync.mockReturnValueOnce(new Promise((_, reject) => { failed = reject; }));
    api.search.mockResolvedValue([{ placeId: 'p1', title: 'Green Valley', subtitle: 'Sector 45, Gurugram' }]);
    api.place.mockResolvedValue({ latitude: 28.5, longitude: 77.1, formattedAddress: 'Green Valley, Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' });
    await open(null);
    await wait(5);
    const input = byLabel('Search for your address') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'green valley');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(400);
    await flush();
    await act(async () => byLabel('Green Valley, Sector 45, Gurugram')!.click());
    await flush();
    await act(async () => failed(new Error('no fix')));
    await settle();
    expect(api.reverse).not.toHaveBeenCalled();
    expect(text()).toContain('Green Valley');
  });

  it('a rest skipped while locate-me runs is named when that locate fails', async () => {
    await open(home);
    await settle();
    api.reverse.mockClear();
    phone.getCurrentPositionAsync.mockRejectedValueOnce(new Error('no fix'));
    let release!: () => void;
    phone.requestForegroundPermissionsAsync.mockReturnValueOnce(new Promise((r) => { release = () => r({ status: 'granted', canAskAgain: true }); }));
    await act(async () => byLabel('Use my current location')!.click());
    // A glide that was already under way comes to rest while the locate runs: not a gesture.
    await act(async () => map.props!.onRegionChange({ latitude: 28.45, longitude: 77.06 }, { isGesture: false }));
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 28.45, longitude: 77.06 }));
    await settle();
    expect(api.reverse).not.toHaveBeenCalled();
    await act(async () => release());
    await settle();
    expect(api.reverse).toHaveBeenCalledWith(28.45, 77.06);
    expect(text()).not.toContain('Finding the address');
  });

  it('location denied: says so, still names the map centre, and "Allow" asks again', async () => {
    phone.requestForegroundPermissionsAsync.mockResolvedValueOnce({ status: 'denied', canAskAgain: true });
    await open(null);
    await settle();
    expect(text()).toContain('Location access is off');
    expect(api.reverse).toHaveBeenCalled();
    await act(async () => byLabel('Allow')!.click());
    await settle();
    expect(phone.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain('Location access is off');
  });

  it('location blocked for good: offers Open settings', async () => {
    phone.requestForegroundPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false });
    const { Linking } = await import('react-native');
    const openSettings = vi.fn().mockResolvedValue(undefined);
    (Linking as unknown as { openSettings: unknown }).openSettings = openSettings;
    await open(null);
    await settle();
    await act(async () => byLabel('Open settings')!.click());
    expect(openSettings).toHaveBeenCalled();
  });

  it('GPS off: says so, and "Turn on" opens the system dialog then finds the phone', async () => {
    phone.hasServicesEnabledAsync.mockResolvedValueOnce(false);
    await open(null);
    await settle();
    expect(text()).toContain("Your phone's location is off");
    phone.enableNetworkProviderAsync.mockResolvedValue(undefined);
    await act(async () => byLabel('Turn on')!.click());
    await settle();
    expect(phone.enableNetworkProviderAsync).toHaveBeenCalled();
    expect(phone.getCurrentPositionAsync).toHaveBeenCalled();
    expect(text()).not.toContain("Your phone's location is off");
  });

  it('offline: says so without a lookup, and names the spot once back online', async () => {
    onlineManager.setOnline(false);
    await open();
    await settle();
    expect(text()).toContain('You are offline');
    expect(api.reverse).not.toHaveBeenCalled();
    expect(disabled(confirmButton())).toBe(true);
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(api.reverse).toHaveBeenCalled();
    expect(text()).toContain('Home collection available');
  });

  it('leaving without confirming answers the opener with null', async () => {
    const { asked } = await open();
    await cleanup();
    await wait(5);
    await expect(asked).resolves.toBeNull();
  });
});

describe('checkout AddressSheet', () => {
  it('opens the map first, then the details form with the confirmed spot filled in', async () => {
    const { AddressSheet } = await import('@/components/checkout/address-sheet');
    const { finishPick } = await import('@/lib/checkout/pick-request');
    const onClose = vi.fn();
    await render(<AddressSheet onClose={onClose} onSaved={vi.fn()} />);
    await flush();
    expect(nav.push).toHaveBeenCalledWith('/location/pick');
    expect(byLabel('House, flat or building')).toBeNull();
    await act(async () => finishPick({ ...home, place: { formattedAddress: 'Block D, Sector 46, Gurugram', city: 'Gurugram', pincode: '122003' } }));
    await flush();
    expect(text()).toContain('Block D, Sector 46, Gurugram');
    expect((byLabel('Pincode') as HTMLInputElement).value).toBe('122003');
    expect((byLabel('City') as HTMLInputElement).value).toBe('Gurugram');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('editing: the new spot replaces the old city, and a double tap on Change opens one map', async () => {
    const { AddressSheet } = await import('@/components/checkout/address-sheet');
    const { finishPick } = await import('@/lib/checkout/pick-request');
    const old = { id: 'a1', line1: 'Flat 1', city: 'Jaipur', pincode: '302021', lat: '26.9', long: '75.8' };
    await render(<AddressSheet address={old as never} onClose={vi.fn()} onSaved={vi.fn()} />);
    await flush();
    await act(async () => finishPick({ ...home, place: { formattedAddress: 'Somewhere', city: '', pincode: '' } }));
    await flush();
    expect((byLabel('City') as HTMLInputElement).value).toBe('');
    expect((byLabel('Pincode') as HTMLInputElement).value).toBe('');
    nav.push.mockClear();
    await act(async () => {
      byLabel('Change the location')!.click();
      byLabel('Change the location')!.click();
    });
    expect(nav.push).toHaveBeenCalledTimes(1);
  });

  it('backing out of the map closes the sheet', async () => {
    const { AddressSheet } = await import('@/components/checkout/address-sheet');
    const { finishPick } = await import('@/lib/checkout/pick-request');
    const onClose = vi.fn();
    await render(<AddressSheet onClose={onClose} onSaved={vi.fn()} />);
    await flush();
    await act(async () => finishPick(null));
    await flush();
    expect(onClose).toHaveBeenCalled();
  });
});
