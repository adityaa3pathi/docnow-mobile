import { router, type Href } from 'expo-router';

/**
 * Back that always goes somewhere. A screen opened from a deep link or a notification has no
 * history, so a plain `router.back()` does nothing; this falls back to `fallback` (Home).
 */
export function safeBack(fallback: Href = '/(tabs)') {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}

/** Taps closer together than this are one tap: the second one would open the screen twice. */
export const NAV_GUARD_MS = 600;
let lastPushAt = -Infinity;

/**
 * `router.push` that ignores a second push within NAV_GUARD_MS, app-wide. A double tap on a card
 * or menu row otherwise stacks the same screen twice (and Back then shows it again).
 */
export function pushOnce(href: Href) {
  const now = Date.now();
  if (now - lastPushAt < NAV_GUARD_MS) return;
  lastPushAt = now;
  router.push(href);
}

/** Tests only: forget the last push so each test starts unguarded. */
export function resetNavGuard() {
  lastPushAt = -Infinity;
}
