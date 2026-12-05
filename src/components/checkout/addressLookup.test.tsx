/**
 * Address lookup through the server's Google endpoints, like the website's LocationPicker:
 * naming a pinned point (server first, phone geocoder as fallback). The search box is tested with
 * its page in location/chooseAddress.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup } from '@/test-utils/render';

const api = vi.hoisted(() => ({
  search: vi.fn(),
  place: vi.fn(),
  reverse: vi.fn(),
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
beforeEach(() => {
  uuid = 0;
  Object.values(api).forEach((f) => f.mockReset());
  phone.reverseGeocodeAsync.mockReset();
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
