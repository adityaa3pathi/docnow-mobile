/**
 * Every sign-out path leaves nothing of the account on the phone, and the next account sees none of
 * it. Data is written through the real modules that own each key, so a module that stops using its
 * registered key fails here too.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderHook, waitFor } from '@/test-utils/render';

import { readDefaultAddressId, saveDefaultAddressId } from './account/store';
import { allergyPromptDue, markAllergyPrompt } from './allergy-prompt';
import { api } from './api';
import { AuthProvider, useAuth } from './auth';
import { offersAskDue, markOffersAsked } from './campaign-consent';
import { keyForCheckout } from './checkout/store';
import { keyFor, loadActiveBooking, loadCheckoutOpened, markCheckoutOpened, saveActiveBooking } from './consult/store';
import { draftKey } from './consult/prescriptionPad';
import { notesKey } from './consult/waitingRoom';
import { readCachedFeatures, writeCachedFeatures } from './features';
import { DEVICE_KEYS, USER_KEYS, USER_SECURE_KEYS } from './storage-keys';
import { loadConversationId, saveConversationId } from './support/store';

const disk = vi.hoisted(() => ({ async: new Map<string, string>(), secure: new Map<string, string>(), failRemove: new Set<string>() }));
const calls = vi.hoisted(() => [] as string[]);
const session = vi.hoisted(() => ({ user: { id: 'user-1', mobile: '9000000001' } as { id: string; mobile: string } | null }));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => disk.async.get(k) ?? null,
    setItem: async (k: string, v: string) => void disk.async.set(k, v),
    removeItem: async (k: string) => {
      if (disk.failRemove.has(k)) throw new Error('disk full');
      disk.async.delete(k);
    },
    getAllKeys: async () => [...disk.async.keys()],
  },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => disk.secure.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void disk.secure.set(k, v),
  deleteItemAsync: async (k: string) => void disk.secure.delete(k),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('@/lib/notifications', () => ({ appVersion: () => '1.2.0' }));

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(async () => ({ data: { user: session.user } })),
    post: vi.fn(async (url: string) => {
      calls.push(`post ${url}`);
      return { data: { accessToken: 'a2', refreshToken: 'r2' } };
    }),
    delete: vi.fn(async (url: string) => {
      calls.push(`delete ${url}`);
      return { data: {} };
    }),
  },
  hasTokens: async () => disk.secure.has('docnow_refresh'),
  saveTokens: async (a: string, r: string) => {
    disk.secure.set('docnow_access', a);
    disk.secure.set('docnow_refresh', r);
  },
  clearTokens: async () => {
    calls.push('clearTokens');
    disk.secure.delete('docnow_access');
    disk.secure.delete('docnow_refresh');
  },
  setSessionExpiredHandler: vi.fn(),
}));

vi.mock('@/lib/push-registration', () => ({
  unregisterPushToken: vi.fn(async () => {
    calls.push('unregisterPushToken');
    disk.secure.delete('docnow_push_registration');
    return 'removed';
  }),
  clearPushRegistration: vi.fn(async () => {
    calls.push('clearPushRegistration');
    disk.secure.delete('docnow_push_registration');
  }),
}));

const CITY = 'Lucknow';

/** What user-1 leaves behind, written by each owning module. */
async function seedFirstAccount() {
  await AsyncStorage.setItem(notesKey('c-1'), JSON.stringify({ v: 1, checked: [], questions: 'chest pain since Monday' }));
  await AsyncStorage.setItem(draftKey('c-1'), JSON.stringify({ v: 1, savedAt: Date.now(), draft: {} }));
  await saveConversationId('conv-of-user-1');
  await saveDefaultAddressId('addr-1');
  await markOffersAsked('user-1');
  await markAllergyPrompt('9000000001');
  await keyFor('slot-1', 'patient-1', 'wallet');
  await markCheckoutOpened('booking-1', 1_700_000_000_000);
  await saveActiveBooking({ id: 'booking-1', slotId: 'slot-1', patientId: 'patient-1', userId: 'user-1' });
  await keyForCheckout('cart-1', 'slot-1', { items: [{ testCode: 'CBC', patientId: 'patient-1' }], slotDate: '2026-12-10', addressId: 'addr-1' });
  await writeCachedFeatures('user-1', { consult: true, push_campaigns: true });
  disk.secure.set(USER_SECURE_KEYS.pushRegistration, JSON.stringify({ token: 't', userId: 'user-1' }));
  await AsyncStorage.setItem(DEVICE_KEYS.city, CITY);
}

/** Only the city (a phone setting) may survive. */
function expectNothingOfTheAccount() {
  expect([...disk.async.keys()]).toEqual([DEVICE_KEYS.city]);
  expect(disk.async.get(DEVICE_KEYS.city)).toBe(CITY);
  expect([...disk.secure.keys()]).toEqual([]);
}

async function signedIn() {
  const hook = await renderHook(() => useAuth(), AuthProvider);
  await waitFor(() => expect(hook.result.current.user?.id).toBe('user-1'));
  return hook;
}

beforeEach(() => {
  disk.async.clear();
  disk.secure.clear();
  disk.failRemove.clear();
  calls.length = 0;
  session.user = { id: 'user-1', mobile: '9000000001' };
  disk.secure.set('docnow_access', 'a1');
  disk.secure.set('docnow_refresh', 'r1');
});
afterEach(cleanup);

describe('every sign-out path clears every key', () => {
  it('seeding really writes a key for each registered entry (so the checks below mean something)', async () => {
    await seedFirstAccount();
    const keys = [...disk.async.keys()];
    // 11 user keys and the city; the owner mark is written at sign-in.
    expect(keys.length).toBe(12);
    expect(keys).toEqual(expect.arrayContaining([USER_KEYS.supportConversation, USER_KEYS.defaultAddress, USER_KEYS.allergyPrompt, USER_KEYS.featuresCache, USER_KEYS.activeBooking]));
  });

  it('signOut', async () => {
    const { result } = await signedIn();
    await seedFirstAccount();

    await result.current.signOut();

    await waitFor(() => expect(result.current.user).toBeNull());
    expectNothingOfTheAccount();
    expect(calls).toEqual(['unregisterPushToken', 'post /api/auth/logout', 'clearTokens']);
  });

  it('signOutEverywhere unregisters the push token before logout-all, then clears', async () => {
    const { result } = await signedIn();
    await seedFirstAccount();

    await result.current.signOutEverywhere();

    await waitFor(() => expect(result.current.user).toBeNull());
    expectNothingOfTheAccount();
    expect(calls).toEqual(['unregisterPushToken', 'post /api/auth/logout-all', 'clearTokens']);
  });

  it('signOutEverywhere keeps the session and its data when logout-all fails', async () => {
    const { result } = await signedIn();
    await seedFirstAccount();
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));

    await expect(result.current.signOutEverywhere()).rejects.toThrow('offline');

    expect(result.current.user?.id).toBe('user-1');
    expect(await loadConversationId()).toBe('conv-of-user-1');
  });

  it('deleteAccount', async () => {
    const { result } = await signedIn();
    await seedFirstAccount();

    await result.current.deleteAccount();

    await waitFor(() => expect(result.current.user).toBeNull());
    expectNothingOfTheAccount();
    expect(calls).toEqual(['delete /api/profile', 'clearPushRegistration', 'unregisterPushToken', 'post /api/auth/logout', 'clearTokens']);
  });

  it('a key that cannot be removed does not stop sign-out or the other keys', async () => {
    const { result } = await signedIn();
    await seedFirstAccount();
    disk.failRemove.add(USER_KEYS.supportConversation);

    await result.current.signOut();

    await waitFor(() => expect(result.current.user).toBeNull());
    expect([...disk.async.keys()].sort()).toEqual([DEVICE_KEYS.city, USER_KEYS.supportConversation].sort());
    expect([...disk.secure.keys()]).toEqual([]);
  });
});

describe('the next account sees nothing from the first', () => {
  async function expectSecondAccountSeesNothing() {
    expect(await loadConversationId()).toBeNull();
    expect(await readDefaultAddressId()).toBeNull();
    expect(await loadActiveBooking()).toBeNull();
    expect(await loadCheckoutOpened('booking-1')).toBeNull();
    expect(await readCachedFeatures('user-1')).toBeNull();
    expect(await AsyncStorage.getItem(notesKey('c-1'))).toBeNull();
    expect(await AsyncStorage.getItem(draftKey('c-1'))).toBeNull();
    expect(await allergyPromptDue('9000000002')).toBe(false);
    expect(await offersAskDue('user-1')).toBe(true);
    expect(await keyFor('slot-1', 'patient-1', 'wallet')).toBe('k_uuid-1');
  }

  it('after the first signs out', async () => {
    const { result } = await signedIn();
    await seedFirstAccount();
    await result.current.signOut();
    await waitFor(() => expect(result.current.user).toBeNull());

    session.user = { id: 'user-2', mobile: '9000000002' };
    await result.current.verifyOtp('9000000002', '123456');
    await waitFor(() => expect(result.current.user?.id).toBe('user-2'));

    await expectSecondAccountSeesNothing();
    expect(await allergyPromptDue('9000000001')).toBe(false);
    expect(disk.async.get(DEVICE_KEYS.city)).toBe(CITY);
  });

  it('when the first never signed out (the session expired) and someone else signs in', async () => {
    await signedIn();
    await seedFirstAccount();
    await cleanup();
    // The session ended without a sign-out: tokens gone, everything else still on the phone.
    disk.secure.clear();
    expect(await AsyncStorage.getItem(USER_KEYS.owner)).toBe('user-1');

    session.user = { id: 'user-2', mobile: '9000000002' };
    const { result } = await renderHook(() => useAuth(), AuthProvider);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await result.current.verifyOtp('9000000002', '123456');
    await waitFor(() => expect(result.current.user?.id).toBe('user-2'));

    await expectSecondAccountSeesNothing();
    // Only the sign-up allergy mark stays (written just before a sign-up, it names its own number),
    // plus the fresh attempt key the check above made for user-2.
    expect([...disk.async.keys()].sort()).toEqual(
      [DEVICE_KEYS.city, USER_KEYS.allergyPrompt, USER_KEYS.owner, 'consult-attempt:slot-1:patient-1:wallet'].sort(),
    );
    expect(await AsyncStorage.getItem(USER_KEYS.owner)).toBe('user-2');
    expect(disk.secure.get('docnow_refresh')).toBe('r2');
  });

  it('the same account signing back in keeps its own notes and drafts', async () => {
    await signedIn();
    await seedFirstAccount();
    await cleanup();
    disk.secure.clear();

    const { result } = await renderHook(() => useAuth(), AuthProvider);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await result.current.verifyOtp('9000000001', '123456');
    await waitFor(() => expect(result.current.user?.id).toBe('user-1'));

    expect(await AsyncStorage.getItem(draftKey('c-1'))).not.toBeNull();
    expect(await loadConversationId()).toBe('conv-of-user-1');
  });
});
