/**
 * Removes what the signed-in person left on the phone, so the next account sees none of it.
 * Every key comes from lib/storage-keys.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { isUserKey, USER_KEYS, USER_SECURE_KEYS } from '@/lib/storage-keys';

/**
 * Best effort and never throws: one key that can't be removed must not stop sign-out, so each
 * removal stands alone. `secure: false` keeps SecureStore (the session) and clears AsyncStorage only;
 * `keep` spares named keys.
 * Returns the keys that could not be removed.
 */
export async function clearUserStorage({ secure = true, keep = [] }: { secure?: boolean; keep?: readonly string[] } = {}): Promise<string[]> {
  let names: string[] = Object.values(USER_KEYS);
  try {
    const all = await AsyncStorage.getAllKeys();
    names = [...new Set([...names, ...all.filter(isUserKey)])];
  } catch {
    // Listing failed: the fixed keys still go, and the owner check at the next sign-in retries.
  }
  names = names.filter((name) => !keep.includes(name));
  const failed: string[] = [];
  const remove = async (name: string, op: (name: string) => Promise<void>) => {
    try {
      await op(name);
    } catch {
      failed.push(name);
    }
  };
  await Promise.all([
    ...names.map((name) => remove(name, (n) => AsyncStorage.removeItem(n))),
    ...(secure ? Object.values(USER_SECURE_KEYS).map((name) => remove(name, (n) => SecureStore.deleteItemAsync(n))) : []),
  ]);
  return failed;
}

/**
 * Called once an account is signed in. Data written for a different account (left behind when a
 * session expired and someone else signed in, or when a clear at sign-out failed) is removed first;
 * then this account owns what is written next. The session itself (SecureStore) is never touched.
 */
export async function claimUserStorage(userId: string): Promise<void> {
  let owner: string | null = null;
  try {
    owner = await AsyncStorage.getItem(USER_KEYS.owner);
  } catch {
    // Unknown owner: keep what is there rather than guess.
  }
  if (owner === userId) return;
  // The allergy and doctor marks are written just before sign-up and name their own mobile number, so they stay.
  if (owner !== null) await clearUserStorage({ secure: false, keep: [USER_KEYS.allergyPrompt, USER_KEYS.doctorSignup] });
  try {
    await AsyncStorage.setItem(USER_KEYS.owner, userId);
  } catch {
    // Without the mark, a later account can't tell this data apart; sign-out still clears it.
  }
}
