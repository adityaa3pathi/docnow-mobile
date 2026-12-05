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
const saveApi = vi.hoisted(() => ({ add: vi.fn(), update: vi.fn() }));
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
    onRegionChange: () => void;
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
  return { ...real, location: { ...real.location, ...api }, addresses: { ...real.addresses, ...saveApi } };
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
const greenValley = { latitude: 28.5, longitude: 77.1, formattedAddress: 'Green Valley, Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' };

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(saveApi).forEach((f) => f.mockReset());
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

  /** Taps the search pill and answers the search page with `place`, as a pick there would. */
  async function searchPick(place: typeof greenValley) {
    await act(async () => byLabel('Search for an area, street or building')!.click());
    expect(nav.push).toHaveBeenLastCalledWith('/location/search');
    const { searchRequest } = await import('@/lib/location/search-request');
    expect(searchRequest.current()?.start.near).toBeTruthy();
    await act(async () => searchRequest.answer(searchRequest.current(), { place }));
    await flush();
  }

  it('a double tap on the search pill opens one search page', async () => {
    await open();
    await settle();
    nav.push.mockClear();
    await act(async () => {
      byLabel('Search for an area, street or building')!.click();
      byLabel('Search for an area, street or building')!.click();
    });
    expect(nav.push).toHaveBeenCalledTimes(1);
    const { searchRequest } = await import('@/lib/location/search-request');
    await act(async () => searchRequest.finish(null));
  });

  it('a search pick names the spot once, and its glide does not ask again', async () => {
    await open();
    await settle();
    api.reverse.mockClear();
    api.serviceability.mockClear();
    await searchPick(greenValley);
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

  it('a search pick made while locating keeps its name when the locate fails', async () => {
    let failed!: (e: Error) => void;
    phone.getCurrentPositionAsync.mockReturnValueOnce(new Promise((_, reject) => { failed = reject; }));
    await open(null);
    await wait(5);
    await searchPick(greenValley);
    await act(async () => failed(new Error('no fix')));
    await settle();
    expect(api.reverse).not.toHaveBeenCalled();
    expect(text()).toContain('Green Valley');
  });

  it('a drag during the opening locate is named, and a failed locate does not rename it', async () => {
    let failed!: (e: Error) => void;
    phone.getCurrentPositionAsync.mockReturnValueOnce(new Promise((_, reject) => { failed = reject; }));
    await open(null);
    await wait(5);
    await act(async () => map.props!.onRegionChange());
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 27.1, longitude: 75.9 }));
    await settle();
    expect(api.reverse).toHaveBeenCalledTimes(1);
    expect(api.reverse).toHaveBeenCalledWith(27.1, 75.9);
    await act(async () => failed(new Error('no fix')));
    await settle();
    expect(api.reverse).toHaveBeenCalledTimes(1);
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

describe('details step (address S3)', () => {
  async function typeInto(label: string, value: string) {
    const el = byLabel(label) as HTMLInputElement | null;
    if (!el) throw new Error(`No input "${label}"`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const input = (label: string) => byLabel(label) as HTMLInputElement;
  const settle = async () => {
    await wait(350);
    await flush();
  };
  async function openAdd() {
    const { addAddress } = await import('@/lib/location/address-request');
    const asked = addAddress({ point: home });
    const { LocationPickerScreen } = await import('./location-picker-screen');
    await render(<LocationPickerScreen />);
    await settle();
    return { asked };
  }

  it('Confirm opens the details sheet over the map with the place, city and the found pincode locked', async () => {
    await openAdd();
    await act(async () => confirmButton().click());
    expect(byLabel('Confirm location')).toBeNull();
    expect(text()).toContain('Add address details');
    expect(text()).toContain('Block D');
    expect(input('City').value).toBe('Gurugram');
    expect(input('Pincode').value).toBe('122003');
    expect(input('Pincode').readOnly).toBe(true);
    expect(input('House / flat / floor').value).toBe('');
    expect(nav.back).not.toHaveBeenCalled();
  });

  it('needs a house before saving, and says so on that field', async () => {
    await openAdd();
    await act(async () => confirmButton().click());
    await act(async () => byLabel('Save address')!.click());
    expect(text()).toContain('Add your house or flat number');
    expect(input('House / flat / floor').getAttribute('aria-invalid')).toBe('true');
    expect(saveApi.add).not.toHaveBeenCalled();
  });

  it('saves house, landmark and label with line1 built for older readers, and answers with the saved address', async () => {
    const saved = { id: 'a7', line1: 'Flat 302, Block D', city: 'Gurugram', pincode: '122003', label: 'Home' };
    saveApi.add.mockResolvedValue(saved);
    const { asked } = await openAdd();
    await act(async () => confirmButton().click());
    await typeInto('House / flat / floor', ' Flat 302 ');
    await typeInto('Landmark', 'Near City Mall');
    await act(async () => byLabel('Home')!.click());
    expect(byLabel('Home')!.getAttribute('aria-checked')).toBe('true');
    await act(async () => byLabel('Save address')!.click());
    await flush();
    expect(saveApi.add).toHaveBeenCalledWith({
      line1: 'Flat 302, Block D, Sector 46',
      house: 'Flat 302',
      street: null,
      landmark: 'Near City Mall',
      label: 'Home',
      formattedAddress: named.formattedAddress,
      city: 'Gurugram',
      pincode: '122003',
      lat: '28.44',
      long: '77.05',
    });
    await expect(asked).resolves.toEqual(saved);
    expect(nav.back).toHaveBeenCalledTimes(1);
  });

  it('"Change" goes back to the map, and what was typed survives a new Confirm', async () => {
    await openAdd();
    await act(async () => confirmButton().click());
    await typeInto('House / flat / floor', 'Flat 302');
    await act(async () => byLabel('Change the location on the map')!.click());
    expect(byLabel('Save address')).toBeNull();
    api.reverse.mockResolvedValue({ formattedAddress: 'Somewhere, Jaipur', city: 'Jaipur', pincode: null });
    await act(async () => map.props!.onRegionChange());
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 26.9, longitude: 75.8 }));
    await settle();
    await act(async () => confirmButton().click());
    expect(input('House / flat / floor').value).toBe('Flat 302');
    expect(input('City').value).toBe('Jaipur');
    // No pincode from the map this time: it can be typed.
    expect(input('Pincode').readOnly).toBe(false);
  });

  it('a typed pincode survives going back to the map and confirming another spot without one', async () => {
    api.reverse.mockResolvedValue({ formattedAddress: 'Somewhere, Jaipur', city: 'Jaipur', pincode: null });
    await openAdd();
    await act(async () => confirmButton().click());
    await typeInto('Pincode', '302021');
    await act(async () => byLabel('Change the location on the map')!.click());
    await act(async () => map.props!.onRegionChange());
    await act(async () => map.props!.onRegionChangeComplete({ latitude: 26.95, longitude: 75.85 }));
    await settle();
    await act(async () => confirmButton().click());
    expect(input('Pincode').value).toBe('302021');
  });

  it('while saving, the sheet cannot be closed, and the saved address still answers', async () => {
    let land!: (a: unknown) => void;
    saveApi.add.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    const { asked } = await openAdd();
    await act(async () => confirmButton().click());
    await typeInto('House / flat / floor', 'Flat 302');
    await act(async () => byLabel('Save address')!.click());
    await act(async () => byLabel('Back to the map')!.click());
    expect(byLabel('Confirm location')).toBeNull();
    const saved = { id: 'a7', line1: 'Flat 302, Block D, Sector 46', city: 'Gurugram', pincode: '122003' };
    await act(async () => land(saved));
    await flush();
    await expect(asked).resolves.toEqual(saved);
  });

  it('editing an older row (line1 only) saves line1 unchanged, without repeating its area', async () => {
    const legacy = { id: 'a1', line1: 'Flat 4B, Block D, Sector 46', city: 'Gurugram', pincode: '122003', lat: '28.44', long: '77.05' };
    saveApi.update.mockResolvedValue({ ...legacy, id: 'a9' });
    const { editAddress } = await import('@/lib/location/address-request');
    void editAddress(legacy);
    const { LocationPickerScreen } = await import('./location-picker-screen');
    await render(<LocationPickerScreen />);
    await settle();
    await act(async () => confirmButton().click());
    expect(input('House / flat / floor').value).toBe(legacy.line1);
    await act(async () => byLabel('Save address')!.click());
    await flush();
    expect(saveApi.update).toHaveBeenCalledWith('a1', expect.objectContaining({ line1: legacy.line1, house: legacy.line1 }));
  });

  it('a failed save says so and stays on the sheet', async () => {
    saveApi.add.mockRejectedValue(new Error('network'));
    const { asked } = await openAdd();
    await act(async () => confirmButton().click());
    await typeInto('House / flat / floor', 'Flat 302');
    await act(async () => byLabel('Save address')!.click());
    await flush();
    expect(text()).toContain('Please try again');
    expect(nav.back).not.toHaveBeenCalled();
    const { openPick } = await import('@/lib/checkout/pick-request');
    expect(openPick()).not.toBeNull();
    void asked;
  });

  it('editing: opens at the address, named as saved, prefills its details and replaces it', async () => {
    const old = { id: 'a1', line1: 'Flat 1, MG Road', city: 'Jaipur', pincode: '302021', lat: '26.9', long: '75.8', house: 'Flat 1', street: 'MG Road', landmark: 'Opp. temple', label: 'Work', formattedAddress: 'MG Road, Jaipur, Rajasthan 302021, India' };
    const replaced = { ...old, id: 'a9', house: 'Flat 9', line1: 'Flat 9, MG Road' };
    saveApi.update.mockResolvedValue(replaced);
    const { editAddress } = await import('@/lib/location/address-request');
    const asked = editAddress(old);
    const { LocationPickerScreen } = await import('./location-picker-screen');
    await render(<LocationPickerScreen />);
    await settle();
    expect(api.reverse).not.toHaveBeenCalled();
    await act(async () => confirmButton().click());
    expect(text()).toContain('Edit address details');
    expect(input('House / flat / floor').value).toBe('Flat 1');
    expect(input('Building / street').value).toBe('MG Road');
    expect(input('Landmark').value).toBe('Opp. temple');
    expect(byLabel('Work')!.getAttribute('aria-checked')).toBe('true');
    await typeInto('House / flat / floor', 'Flat 9');
    await act(async () => byLabel('Save address')!.click());
    await flush();
    expect(saveApi.update).toHaveBeenCalledWith('a1', expect.objectContaining({ line1: 'Flat 9, MG Road', house: 'Flat 9', label: 'Work', lat: '26.9', long: '75.8' }));
    await expect(asked).resolves.toEqual(replaced);
  });

  it('a plain pick (no details) still answers on Confirm', async () => {
    const { pickLocation } = await import('@/lib/checkout/pick-request');
    const asked = pickLocation({ point: home });
    const { LocationPickerScreen } = await import('./location-picker-screen');
    await render(<LocationPickerScreen />);
    await settle();
    await act(async () => confirmButton().click());
    expect(byLabel('Save address')).toBeNull();
    await expect(asked).resolves.toMatchObject({ ...home, place: { city: 'Gurugram' } });
  });
});

describe('map opened at a search pick', () => {
  it('shows the name it was given without asking Google again', async () => {
    const { pickLocation } = await import('@/lib/checkout/pick-request');
    void pickLocation({ point: { latitude: 28.5, longitude: 77.1 }, place: { formattedAddress: 'Green Valley, Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' } });
    const { LocationPickerScreen } = await import('./location-picker-screen');
    await render(<LocationPickerScreen />);
    await wait(50);
    await flush();
    expect(api.reverse).not.toHaveBeenCalled();
    expect(api.serviceability).toHaveBeenCalledWith('28.5', '77.1', '122003');
    expect(text()).toContain('Green Valley');
    expect(text()).toContain('Home collection available');
  });
});
