/**
 * "Any allergies?" is asked once, right after sign-up. The sign-up screen marks the new account's
 * mobile number here before creating it; the prompt shows when that account is signed in, then clears.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { USER_KEYS } from '@/lib/storage-keys';

const KEY = USER_KEYS.allergyPrompt;
const digits = (mobile: string) => mobile.replace(/\D/g, '').slice(-10);

export async function markAllergyPrompt(mobile: string): Promise<void> {
  await AsyncStorage.setItem(KEY, digits(mobile)).catch(() => {});
}

export async function clearAllergyPrompt(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

/** True when `mobile` is the account that just signed up and has not been asked yet. */
export async function allergyPromptDue(mobile: string | undefined | null): Promise<boolean> {
  if (!mobile) return false;
  const marked = await AsyncStorage.getItem(KEY).catch(() => null);
  return !!marked && marked === digits(mobile);
}
