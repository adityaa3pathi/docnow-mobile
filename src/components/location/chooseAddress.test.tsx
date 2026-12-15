/**
 * Address S2: the full-screen place search (3 letters + a pause, the typed words in bold, recent
 * searches when empty, "powered by Google", a pick answers the opener) and the Choose address screen
 * (saved cards with distance, only the tapped address is checked with the lab partner, ⋯ Edit and
 * Delete, current location and search lead to the map and then the details step, whose saved
 * address answers the opener).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, StrictMode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, flush, render } from '@/test-utils/render';

const api = vi.hoisted(() => ({
  search: vi.fn(),
  place: vi.fn(),
  reverse: vi.fn(),
  serviceability: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
}));
const phone = vi.hoisted(() => ({
  getForegroundPermissionsAsync: vi.fn(),
  hasServicesEnabledAsync: vi.fn(),
  getLastKnownPositionAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  requestForegroundPermissionsAsync: vi.fn(),
  reverseGeocodeAsync: vi.fn(),
}));
const nav = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
const storage = vi.hoisted(() => new Map<string, string>());
let uuid = 0;

vi.mock('expo-crypto', () => ({ randomUUID: () => `session-${++uuid}` }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-router', () => ({ router: nav }));
vi.mock('expo-location', () => ({ ...phone, Accuracy: { Balanced: 3 } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => storage.get(k) ?? null,
    setItem: async (k: string, v: string) => void storage.set(k, v),
    removeItem: async (k: string) => void storage.delete(k),
  },
}));
vi.mock('@/lib/checkout/api', async (orig) => {
  const real = await orig<typeof import('@/lib/checkout/api')>();
  return {
    ...real,
    location: { ...real.location, search: api.search, place: api.place, reverse: api.reverse, serviceability: api.serviceability },
    addresses: { ...real.addresses, list: api.list, remove: api.remove },
  };
});

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function typeInto(label: string, value: string) {
  const el = byLabel(label) as HTMLInputElement | null;
  if (!el) throw new Error(`No input "${label}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const click = (label: string) => act(async () => byLabel(label)!.click());
/** React Query hands results over on a timer; chained queries need more than one turn. */
const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await wait(0);
    await flush();
  }
};

const greenValley = { placeId: 'p1', title: 'Green Valley', subtitle: 'Sector 45, Gurugram' };
const greenPlace = { latitude: 28.5, longitude: 77.1, formattedAddress: 'Green Valley, Sector 45, Gurugram', city: 'Gurugram', pincode: '122003' };
const here = { latitude: 26.9124, longitude: 75.7873 };
const flat = { id: 'a1', line1: 'EWS/2/9 Ashiana Greens', city: 'Jaipur', pincode: '302021', lat: '26.9124', long: '75.7973' };
const office = { id: 'a2', line1: 'Tower B, Cyber City', city: 'Gurugram', pincode: '122002', lat: '28.4950', long: '77.0895' };
const old = { id: 'a3', line1: 'House 4', city: 'Delhi', pincode: '110001', lat: null, long: null };

let client: QueryClient;

beforeEach(() => {
  uuid = 0;
  storage.clear();
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(phone).forEach((f) => f.mockReset());
  nav.push.mockReset();
  nav.back.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  phone.getForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
  phone.hasServicesEnabledAsync.mockResolvedValue(true);
  phone.getLastKnownPositionAsync.mockResolvedValue({ coords: here });
  api.list.mockResolvedValue([flat, office, old]);
});
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  const { searchRequest } = await import('@/lib/location/search-request');
  const { chooseRequest } = await import('@/lib/location/choose-request');
  const { finishPick } = await import('@/lib/checkout/pick-request');
  searchRequest.finish(null);
  chooseRequest.finish(null);
  finishPick(null);
});

describe('place search page', () => {
  async function open(near: { latitude: number; longitude: number } | null = { latitude: 28.4, longitude: 77 }) {
    const { searchPlace } = await import('@/lib/location/search-request');
    const asked = searchPlace({ near });
    expect(nav.push).toHaveBeenCalledWith('/location/search');
    const { PlaceSearchScreen } = await import('./place-search-screen');
    const { SEARCH_DELAY_MS } = await import('./use-place-search');
    await render(<QueryClientProvider client={client}><PlaceSearchScreen /></QueryClientProvider>);
    await settle();
    return { asked, delay: SEARCH_DELAY_MS };
  }

  it('waits for 3 letters and a pause, then lists suggestions near the opener', async () => {
    api.search.mockResolvedValue([greenValley]);
    const { delay } = await open();
    await typeInto('Search for your address', 'gr');
    await wait(delay + 50);
    expect(api.search).not.toHaveBeenCalled();
    await typeInto('Search for your address', 'gre');
    await typeInto('Search for your address', 'green v');
    await wait(delay + 50);
    await flush();
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(api.search).toHaveBeenCalledWith('green v', 'session-1', { latitude: 28.4, longitude: 77 });
    expect(byLabel('Green Valley, Sector 45, Gurugram')).not.toBeNull();    expect(text()).toContain('powered by Google');
  });

  it('shows no Google credit while nothing from Google is on screen', async () => {
    await open();
    expect(text()).toContain('Type at least');
    expect(text()).not.toContain('powered by Google');
  });

  it('bolds the typed words in each suggestion, in their own runs', async () => {
    api.search.mockResolvedValue([greenValley]);
    const { delay } = await open();
    await typeInto('Search for your address', 'green v');
    await wait(delay + 50);
    await flush();
    const row = byLabel('Green Valley, Sector 45, Gurugram')!;
    const runs = [...row.querySelectorAll('span, div')].filter((el) => el.children.length === 0).map((el) => el.textContent);
    expect(runs).toContain('Green V');
    expect(runs).toContain('alley');
  });

  it('shows only the newest search when an older reply comes back late', async () => {
    let slow!: (v: unknown) => void;
    api.search
      .mockReturnValueOnce(new Promise((r) => { slow = r; }))
      .mockResolvedValueOnce([{ placeId: 'p2', title: 'Malviya Nagar', subtitle: 'Jaipur' }]);
    const { delay } = await open();
    await typeInto('Search for your address', 'gre');
    await wait(delay + 50);
    await typeInto('Search for your address', 'malviya');
    await wait(delay + 50);
    await flush();
    await act(async () => slow([greenValley]));
    await flush();
    expect(byLabel('Malviya Nagar, Jaipur')).not.toBeNull();
    expect(byLabel('Green Valley, Sector 45, Gurugram')).toBeNull();
  });

  it('a pick opens the place with the same session, remembers it, answers the opener and closes', async () => {
    api.search.mockResolvedValue([greenValley]);
    api.place.mockResolvedValue(greenPlace);
    const { asked, delay } = await open();
    await typeInto('Search for your address', 'green valley');
    await wait(delay + 50);
    await flush();
    await click('Green Valley, Sector 45, Gurugram');
    await flush();
    expect(api.place).toHaveBeenCalledWith('p1', 'session-1');
    await expect(asked).resolves.toEqual({ place: greenPlace });
    expect(nav.back).toHaveBeenCalled();
    // The picked name in the box is not a new search.
    await wait(delay + 50);
    expect(api.search).toHaveBeenCalledTimes(1);
    const { readRecent } = await import('@/lib/location/recent-searches-store');
    expect(await readRecent()).toEqual([greenValley]);
  });

  it('a failed search says so; a failed pick stays open and says so', async () => {
    api.search.mockRejectedValueOnce(new Error('502')).mockResolvedValue([greenValley]);
    api.place.mockRejectedValue(new Error('502'));
    const { asked, delay } = await open();
    await typeInto('Search for your address', 'green valley');
    await wait(delay + 50);
    await flush();
    expect(text()).toContain('Search is not working right now');
    await typeInto('Search for your address', 'green valley 2');
    await wait(delay + 50);
    await flush();
    await click('Green Valley, Sector 45, Gurugram');
    await flush();
    expect(text()).toContain('Could not open that place');
    expect(nav.back).not.toHaveBeenCalled();
    const { searchRequest } = await import('@/lib/location/search-request');
    expect(searchRequest.current()).not.toBeNull();
    void asked;
  });

  it('with the box empty it lists recent searches and the Google mark; a recent opens like a pick', async () => {
    const { rememberSearch } = await import('@/lib/location/recent-searches-store');
    await rememberSearch({ placeId: 'p2', title: 'Malviya Nagar', subtitle: 'Jaipur' });
    await rememberSearch(greenValley);
    api.place.mockResolvedValue(greenPlace);
    const { asked } = await open();
    expect(text()).toContain('Recent searches');
    expect(text()).toContain('powered by Google');
    expect(text().indexOf('Green Valley')).toBeLessThan(text().indexOf('Malviya Nagar'));
    await click('Malviya Nagar, Jaipur');
    await flush();
    expect(api.search).not.toHaveBeenCalled();
    expect(api.place).toHaveBeenCalledWith('p2', 'session-1');
    await expect(asked).resolves.toEqual({ place: greenPlace });
  });

  it('backing out answers the opener with null', async () => {
    const { asked } = await open();
    await cleanup();
    await wait(5);
    await expect(asked).resolves.toBeNull();
  });
});

describe('Choose address screen', () => {
  async function open(selectedId: string | null = 'a1') {
    const { chooseAddress } = await import('@/lib/location/choose-request');
    const asked = chooseAddress({ selectedId });
    expect(nav.push).toHaveBeenCalledWith('/location/choose');
    nav.push.mockClear();
    const { ChooseAddressScreen } = await import('./choose-address-screen');
    await render(<QueryClientProvider client={client}><ChooseAddressScreen /></QueryClientProvider>);
    await settle();
    return { asked };
  }
  const card = (address: typeof flat | typeof old, distance = '') =>
    byLabel(`Use ${address.line1}, ${address.city} - ${address.pincode}${distance ? `, ${distance} away` : ''}`);

  it('lists saved addresses with their distance from the phone, and checks none of them', async () => {
    await open();
    expect(text()).toContain('Use current location');
    expect(card(flat, '990 m')).not.toBeNull();
    // Jaipur to Cyber City, Gurugram: whole kilometres past 10 km.
    expect(document.querySelector('[aria-label^="Use Tower B"]')?.getAttribute('aria-label')).toMatch(/, \d{3} km away$/);
    // No coordinates: no distance.
    expect(card(old)).not.toBeNull();
    expect(text()).toContain('Selected');
    expect(api.serviceability).not.toHaveBeenCalled();
    // Never asks for location here.
    expect(phone.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('shows no distance when location is not allowed', async () => {
    phone.getForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' });
    await open();
    expect(card(flat)).not.toBeNull();
    expect(phone.getLastKnownPositionAsync).not.toHaveBeenCalled();
  });

  it('a tapped address we collect at answers the opener', async () => {
    api.serviceability.mockResolvedValue({ data: { zone_id: 7 } });
    const { asked } = await open();
    await act(async () => card(flat, '990 m')!.click());
    await flush();
    expect(api.serviceability).toHaveBeenCalledTimes(1);
    expect(api.serviceability).toHaveBeenCalledWith('26.9124', '75.7973', '302021');
    await expect(asked).resolves.toEqual(flat);
    expect(nav.back).toHaveBeenCalled();
  });

  it('a tapped address the lab partner turns down says so in red and cannot be used', async () => {
    api.serviceability.mockResolvedValue({ data: null });
    await open();
    await act(async () => card(flat, '990 m')!.click());
    await flush();
    expect(text()).toContain("We don't collect here yet");
    expect(nav.back).not.toHaveBeenCalled();
    const { chooseRequest } = await import('@/lib/location/choose-request');
    expect(chooseRequest.current()).not.toBeNull();
  });

  it('a failed check, or an address without coordinates, still goes ahead (checkout checks again)', async () => {
    api.serviceability.mockRejectedValue(new Error('500'));
    let { asked } = await open();
    await act(async () => card(flat, '990 m')!.click());
    await flush();
    await expect(asked).resolves.toEqual(flat);
    await cleanup();
    api.serviceability.mockClear();
    ({ asked } = await open());
    await act(async () => card(old)!.click());
    await flush();
    expect(api.serviceability).not.toHaveBeenCalled();
    await expect(asked).resolves.toEqual(old);
  });

  it('⋯ Delete asks first, then deletes; the server refusing the only address is shown', async () => {
    vi.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.style === 'destructive')?.onPress?.());
    let refuse!: () => void;
    api.remove.mockReturnValueOnce(new Promise((_, reject) => { refuse = () => reject(Object.assign(new Error('400'), { isAxiosError: true, response: { status: 400, data: { error: 'You need at least one saved address' } } })); }));
    await open();
    await click(`More options for ${flat.line1}, ${flat.city} - ${flat.pincode}`);
    await click('Delete address');
    expect(byLabel('Working on this address')).not.toBeNull();
    await act(async () => refuse());
    await settle();
    expect(byLabel('Working on this address')).toBeNull();
    expect(Alert.alert).toHaveBeenCalled();
    expect(api.remove).toHaveBeenCalledWith('a1');
    expect(text()).toContain('You need at least one saved address');
  });

  it('⋯ Edit opens the map at that address, already named, with its details to edit', async () => {
    await open();
    await click(`More options for ${office.line1}, ${office.city} - ${office.pincode}`);
    await click('Edit address');
    expect(nav.push).toHaveBeenCalledWith('/location/pick');
    const { openPick } = await import('@/lib/checkout/pick-request');
    expect(openPick()?.start).toEqual({
      point: { latitude: 28.495, longitude: 77.0895 },
      place: { formattedAddress: '', city: 'Gurugram', pincode: '122002' },
      details: { edit: office },
    });
  });

  it('⋯ Edit of an address at 0,0 opens the map at the phone, not at the saved name', async () => {
    const zero = { ...office, id: 'a5', line1: 'Plot 5', lat: '0', long: '0' };
    api.list.mockResolvedValue([flat, zero]);
    await open();
    await click(`More options for ${zero.line1}, ${zero.city} - ${zero.pincode}`);
    await click('Edit address');
    const { openPick } = await import('@/lib/checkout/pick-request');
    expect(openPick()?.start).toEqual({ details: { edit: zero } });
  });

  it('⋯ Edit of an address without coordinates opens the map at the phone', async () => {
    await open();
    await click(`More options for ${old.line1}, ${old.city} - ${old.pincode}`);
    await click('Edit address');
    const { openPick } = await import('@/lib/checkout/pick-request');
    expect(openPick()?.start).toEqual({ details: { edit: old } });
  });

  it('editing the selected address keeps it selected under its new id, and back answers with it', async () => {
    const { asked } = await open('a2');
    await click(`More options for ${office.line1}, ${office.city} - ${office.pincode}`);
    await click('Edit address');
    const replaced = { ...office, id: 'a9', label: 'Work' };
    api.list.mockResolvedValue([flat, replaced, old]);
    const { finishPick } = await import('@/lib/checkout/pick-request');
    await act(async () => finishPick({ latitude: 28.495, longitude: 77.0895, place: { formattedAddress: '', city: 'Gurugram', pincode: '122002' }, saved: replaced }));
    await settle();
    // The edited card now carries its label as the title.
    expect(text()).toContain('Work');
    expect(text()).toContain('Selected');
    expect(nav.back).not.toHaveBeenCalled();
    // Going back now hands the opener the edited address, so Home follows the new id.
    await cleanup();
    await wait(5);
    await expect(asked).resolves.toEqual(replaced);
  });

  it('Use current location opens the map, then the details step; the new address answers the opener', async () => {
    const { asked } = await open();
    await click('Use current location');
    expect(nav.push).toHaveBeenCalledWith('/location/pick');
    const { finishPick, openPick } = await import('@/lib/checkout/pick-request');
    expect(openPick()?.start).toEqual({ details: {} });
    const spot = { ...here, place: { formattedAddress: 'Ashiana Greens, Jaipur', city: 'Jaipur', pincode: '302021' } };
    const added = { id: 'a7', line1: 'Flat 2', city: 'Jaipur', pincode: '302021', lat: '26.9', long: '75.8' };
    await act(async () => finishPick({ ...spot, saved: added }));
    await flush();
    await expect(asked).resolves.toEqual(added);
    expect(nav.back).toHaveBeenCalled();
  });

  it('backing out of the map leaves the list as it was', async () => {
    await open();
    await click('Use current location');
    const { finishPick } = await import('@/lib/checkout/pick-request');
    await act(async () => finishPick(null));
    await flush();
    expect(nav.back).not.toHaveBeenCalled();
    // And the row works again.
    nav.push.mockClear();
    await click('Use current location');
    expect(nav.push).toHaveBeenCalledWith('/location/pick');
  });

  it('search opens the search page near the phone, and its pick opens the map there, already named', async () => {
    await open();
    await click('Search for an area, street or building');
    expect(nav.push).toHaveBeenCalledWith('/location/search');
    const { searchRequest } = await import('@/lib/location/search-request');
    expect(searchRequest.current()?.start.near).toEqual(here);
    await act(async () => searchRequest.answer(searchRequest.current(), { place: greenPlace }));
    await flush();
    const { openPick } = await import('@/lib/checkout/pick-request');
    expect(nav.push).toHaveBeenLastCalledWith('/location/pick');
    expect(openPick()?.start).toEqual({
      point: { latitude: 28.5, longitude: 77.1 },
      place: { formattedAddress: greenPlace.formattedAddress, city: 'Gurugram', pincode: '122003' },
      details: {},
    });
  });

  it('lists recent searches; one opens the map at that place', async () => {
    const { rememberSearch } = await import('@/lib/location/recent-searches-store');
    await rememberSearch(greenValley);
    api.place.mockResolvedValue(greenPlace);
    await open();
    expect(text()).toContain('Recent searches');
    await click('Green Valley, Sector 45, Gurugram');
    await flush();
    expect(api.place).toHaveBeenCalledWith('p1', expect.any(String));
    const { openPick } = await import('@/lib/checkout/pick-request');
    expect(openPick()?.start.point).toEqual({ latitude: 28.5, longitude: 77.1 });
  });

  it('backing out answers the opener with null', async () => {
    const { asked } = await open();
    await cleanup();
    await wait(5);
    await expect(asked).resolves.toBeNull();
  });

  it('never offers a soft-deleted row', async () => {
    api.list.mockResolvedValue([flat, { ...office, isDeleted: true }]);
    await open();
    expect(card(flat, '990 m')).not.toBeNull();
    expect(text()).not.toContain('Tower B');
  });

  it("still answers under React's dev-mode double effects", async () => {
    api.serviceability.mockResolvedValue({ data: { zone_id: 7 } });
    const { chooseAddress } = await import('@/lib/location/choose-request');
    const asked = chooseAddress({ selectedId: null });
    const { ChooseAddressScreen } = await import('./choose-address-screen');
    await render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <ChooseAddressScreen />
        </QueryClientProvider>
      </StrictMode>,
    );
    await settle();
    await wait(5);
    await act(async () => card(flat, '990 m')!.click());
    await flush();
    await expect(asked).resolves.toEqual(flat);
  });
});
