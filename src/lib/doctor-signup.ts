/**
 * "Join as a doctor" is chosen on the sign-up screen. The screen marks the new account's mobile
 * number here before creating it; once that account is signed in the app opens the doctor
 * application form once, then clears the mark.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { USER_KEYS } from '@/lib/storage-keys';

const KEY = USER_KEYS.doctorSignup;
const digits = (mobile: string) => mobile.replace(/\D/g, '').slice(-10);

export async function markDoctorSignup(mobile: string): Promise<void> {
  await AsyncStorage.setItem(KEY, digits(mobile)).catch(() => {});
}

export async function clearDoctorSignup(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

/** True when `mobile` is the account that just signed up as a doctor and has not seen the form yet. */
export async function doctorSignupDue(mobile: string | undefined | null): Promise<boolean> {
  if (!mobile) return false;
  const marked = await AsyncStorage.getItem(KEY).catch(() => null);
  return !!marked && marked === digits(mobile);
}
