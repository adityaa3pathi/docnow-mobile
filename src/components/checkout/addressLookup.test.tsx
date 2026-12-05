/**
 * Address lookup through the server's Google endpoints, like the website's LocationPicker:
 * the search box (suggestions, pick, one session per search), naming a pinned point (server first,
 * phone geocoder as fallback), and the lab sheet handing "add address" to the map sheet.
 */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, flush, render, waitFor } from '@/test-utils/render';

const api = vi.hoisted(() => ({
  search: vi.fn(),
  place: vi.fn(),
  reverse: vi.fn(),
  list: vi.fn(),
}));
const phone = vi.hoisted(() => ({ reverseGeocodeAsync: vi.fn() }));
let uuid = 0;
vi.mock('expo-crypto', () => ({ randomUUID: () => `session-${++uuid}` }));
vi.mock('expo-location', () => ({
  reverseGeocodeAsync: phone.reverseGeocodeAsync,
  requestForegroundPermissionsAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  Accuracy: { Balanced: 3 },
}));
vi.mock('@/lib/checkout/api', async (orig) => {
  const real = await orig<typeof import('@/lib/checkout/api')>();
  return { ...real, location: { ...real.location, search: api.search, place: api.place, reverse: api.reverse } };
});
vi.mock('@/lib/tests/api', () => ({ addressesApi: { list: api.list, delete: vi.fn() } }));
// The map sheet is the checkout one; the lab-sheet test only checks the hand-off to it.
const mapSheet = vi.hoisted(() => ({ props: null as null | { onSaved: (a: unknown) => void; onClose: () => void } }));
vi.mock('@/components/checkout/address-sheet', () => ({
  AddressSheet: (props: { onSaved: (a: unknown) => void; onClose: () => void }) => {
    mapSheet.props = props;
    return <span data-testid="map-sheet" />;
  },
}));

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function typeInto(label: string, value: string) {
  const el = byLabel(label) as HTMLInputElement | null;
  if (!el) throw new Error(`No input "${label}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(() => {
  uuid = 0;
  Object.values(api).forEach((f) => f.mockReset());
  phone.reverseGeocodeAsync.mockReset();
  mapSheet.props = null;
});
afterEach(cleanup);

describe('placeFromServer', () => {
  it('keeps a 6-digit pincode, drops anything else, and is null when empty', async () => {
    const { placeFromServer } = await import('@/lib/checkout');
    expect(placeFromServer({ formattedAddress: 'Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' })).toEqual({ formattedAddress: 'Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' });
    expect(placeFromServer({ formattedAddress: 'Somewhere', city: null, pincode: '1220' })).toEqual({ formattedAddress: 'Somewhere', city: '', pincode: '' });
    expect(placeFromServer({ formattedAddress: '', city: null, pincode: null })).toBeNull();
    expect(placeFromServer(null)).toBeNull();
  });
});

describe('describePosition', () => {
  const point = { latitude: 28.44, longitude: 77.05 };

  it('uses Google through the server first', async () => {
    const { describePosition } = await import('@/lib/checkout/location');
    api.reverse.mockResolvedValue({ formattedAddress: 'Block D, Sector 46, Gurugram', city: 'Gurugram', pincode: '122003' });
    expect(await describePosition(point)).toEqual({ formattedAddress: 'Block D, Sector 46, Gurugram', city: 'Gurugram', pincode: '122003' });
    expect(api.reverse).toHaveBeenCalledWith(28.44, 77.05);
    expect(phone.reverseGeocodeAsync).not.toHaveBeenCalled();
  });

  it("falls back to the phone's geocoder when the server fails or has no pincode", async () => {
    const { describePosition } = await import('@/lib/checkout/location');
    phone.reverseGeocodeAsync.mockResolvedValue([{ name: 'Block D', city: 'Gurugram', postalCode: '122003' }]);
    api.reverse.mockRejectedValueOnce(new Error('offline'));
    expect(await describePosition(point)).toMatchObject({ city: 'Gurugram', pincode: '122003' });
    api.reverse.mockResolvedValueOnce({ formattedAddress: 'Somewhere', city: 'Gurugram', pincode: null });
    expect(await describePosition(point)).toMatchObject({ pincode: '122003' });
    expect(phone.reverseGeocodeAsync).toHaveBeenCalledTimes(2);
  });
});

describe('PlaceSearch', () => {
  async function mount(onPick = vi.fn()) {
    const { PlaceSearch, SEARCH_DELAY_MS } = await import('./place-search');
    await render(<PlaceSearch near={{ latitude: 28.4, longitude: 77 }} onPick={onPick} />);
    return { onPick, delay: SEARCH_DELAY_MS };
  }

  it('waits for 3 letters and a pause, then lists suggestions near the map', async () => {
    api.search.mockResolvedValue([{ placeId: 'p1', title: 'Green Valley', subtitle: 'Sector 45, Gurugram' }]);
    const { delay } = await mount();
    await typeInto('Search for your address', 'gr');
    await wait(delay + 50);
    expect(api.search).not.toHaveBeenCalled();
    await typeInto('Search for your address', 'gre');
    await typeInto('Search for your address', 'green v');
    await wait(delay + 50);
    await flush();
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(api.search).toHaveBeenCalledWith('green v', 'session-1', { latitude: 28.4, longitude: 77 });
    expect(text()).toContain('Green Valley');
    expect(text()).toContain('Sector 45, Gurugram');
  });

  it('a pick opens the place with the same session, hands it over and clears the list', async () => {
    api.search.mockResolvedValue([{ placeId: 'p1', title: 'Green Valley', subtitle: 'Sector 45, Gurugram' }]);
    const found = { latitude: 28.44, longitude: 77.06, formattedAddress: 'Sector 45, Gurugram 122003', city: 'Gurugram', pincode: '122003' };
    api.place.mockResolvedValue(found);
    const { onPick, delay } = await mount();
    await typeInto('Search for your address', 'green valley');
    await wait(delay + 50);
    await flush();
    await act(async () => byLabel('Green Valley, Sector 45, Gurugram')!.click());
    await flush();
    expect(api.place).toHaveBeenCalledWith('p1', 'session-1');
    expect(onPick).toHaveBeenCalledWith(found);
    expect(byLabel('Green Valley, Sector 45, Gurugram')).toBeNull();
    // The picked name in the box is not a new search: the list stays closed over the map.
    await wait(delay + 50);
    await flush();
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(byLabel('Green Valley, Sector 45, Gurugram')).toBeNull();
    // Typing again does search.
    await typeInto('Search for your address', 'green valley 2');
    await wait(delay + 50);
    await flush();
    expect(api.search).toHaveBeenCalledTimes(2);
  });

  it('a failed search says so and points to the map', async () => {
    api.search.mockRejectedValue(new Error('502'));
    const { delay } = await mount();
    await typeInto('Search for your address', 'green valley');
    await wait(delay + 50);
    await flush();
    expect(text()).toContain('Move the map to your place instead');
  });
});

describe('lab address sheet', () => {
  it('"+ Add New Address" opens the map sheet, and the saved address is selected', async () => {
    const saved = { id: 'a2', line1: 'Flat 1', city: 'Gurugram', pincode: '122003', lat: '28.4', long: '77' };
    api.list.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...saved, userId: 'u1', isDeleted: false }]);
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { AddressSheet } = await import('@/components/tests/address-sheet');
    await render(<AddressSheet visible onSelect={onSelect} onClose={onClose} />);
    await flush();
    await act(async () => byLabel('Add a new address')!.click());
    await waitFor(() => expect(document.querySelector('[data-testid="map-sheet"]')).not.toBeNull());
    await act(async () => mapSheet.props!.onSaved(saved));
    await flush();
    expect(onSelect).toHaveBeenCalledWith({ ...saved, userId: 'u1', isDeleted: false });
    expect(onClose).toHaveBeenCalled();
  });
});
