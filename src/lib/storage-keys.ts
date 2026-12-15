/**
 * Every key this app keeps on the phone (AsyncStorage and SecureStore), in one place.
 *
 * Kept free of native modules so pure, tested files can import their key from here. Each module
 * that stores something takes its key (or key prefix) from this file; storage-keys.test.ts fails
 * when a storage call uses a key written anywhere else, so a new key can't skip this list.
 *
 * Everything under USER_* belongs to the signed-in person and is removed on every sign-out path
 * (lib/user-storage.ts, called from lib/auth.tsx). DEVICE_KEYS are kept across accounts on purpose.
 */

/** AsyncStorage keys that belong to the signed-in person. */
export const USER_KEYS = {
  /** The support chat conversation (lib/support/store.ts); same name the website uses. */
  supportConversation: 'docnow_support_conversation_id',
  /** The chosen delivery address (lib/account/store.ts). */
  defaultAddress: 'docnow_default_address',
  /** "Any allergies?" after sign-up, marked with the new account's mobile (lib/allergy-prompt.ts). */
  allergyPrompt: 'docnow_allergy_prompt',
  /** "Join as a doctor" at sign-up, marked with the new account's mobile (lib/doctor-signup.ts). */
  doctorSignup: 'docnow_doctor_signup',
  /** The last feature flags answer, tagged with its account (lib/features.tsx). */
  featuresCache: 'docnow_features_v1',
  /** The last five places picked in address search (lib/location/recent-searches-store.ts). */
  recentPlaceSearches: 'docnow_recent_place_searches',
  /** A paid booking to resume after the app was killed (lib/consult/bookingFlow.ts). */
  activeBooking: 'consult-active-booking',
  /** Which account the data below was written for (lib/user-storage.ts). */
  owner: 'docnow_storage_owner',
} as const;

/** AsyncStorage key prefixes that belong to the signed-in person; the rest of the key is an id. */
export const USER_KEY_PREFIXES = {
  /** Symptom notes and checklist before a call, per consultation (lib/consult/waitingRoom.ts). */
  precallNotes: 'docnow_precall_',
  /** A doctor's unsent prescription, per consultation (lib/consult/prescriptionPad.ts). */
  prescriptionDraft: 'docnow_rx_draft_',
  /** The one offers ask, per account (lib/campaign-consent.ts). */
  offersAsked: 'docnow_offers_asked_',
  /** Consultation booking idempotency keys (lib/consult/idempotency.ts). */
  consultAttempt: 'consult-attempt:',
  /** When a consultation checkout was last opened (lib/consult/store.ts). */
  consultCheckoutOpened: 'consult-checkout-opened:',
  /** Lab and pharmacy checkout idempotency keys (lib/checkout/attempt.ts). */
  checkoutAttempt: 'checkout-attempt:',
} as const;

/** SecureStore keys that belong to the signed-in person. */
export const USER_SECURE_KEYS = {
  accessToken: 'docnow_access',
  refreshToken: 'docnow_refresh',
  /** Which push token this phone registered, and for whom (lib/push-registration.ts). */
  pushRegistration: 'docnow_push_registration',
} as const;

/**
 * AsyncStorage keys kept when someone signs out.
 *
 * The city (lib/location/context.tsx) is a setting of the phone, not of the account: it is chosen
 * before anyone signs in, the website keeps it the same way, it holds a city name only (no address
 * or position), and the next person on a shared phone is almost always in the same city.
 */
export const DEVICE_KEYS = {
  city: 'docnow_selected_city',
} as const;

const userKeys: readonly string[] = Object.values(USER_KEYS);
const userPrefixes: readonly string[] = Object.values(USER_KEY_PREFIXES);

/** True for an AsyncStorage key that belongs to the signed-in person. */
export function isUserKey(key: string): boolean {
  return userKeys.includes(key) || userPrefixes.some((p) => key.startsWith(p));
}
