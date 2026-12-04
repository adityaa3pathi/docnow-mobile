/**
 * Over-the-air updates (expo-updates). The native side already checks at each launch and downloads
 * in the background (app.json `updates.checkAutomatically: ON_LOAD`, no wait), so an update applies
 * on the next start. People rarely kill the app, though, so this also checks on a return to the
 * foreground, at most once an hour, and downloads what it finds for the next start.
 *
 * It never reloads a running app: that could drop someone out of a call or a payment.
 */
import * as Updates from 'expo-updates';
import { useRef } from 'react';

import { useAppActive } from '@/hooks/use-app-active';

export const OTA_CHECK_INTERVAL_MS = 60 * 60 * 1000;

let busy = false;

/** Checks for an update and downloads it. Never throws; true when one was downloaded. */
export async function downloadUpdateIfAny(): Promise<boolean> {
  if (!Updates.isEnabled || busy) return false;
  busy = true;
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return false;
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew;
  } catch {
    // Offline or the update server is down: the next launch checks again.
    return false;
  } finally {
    busy = false;
  }
}

export function useOtaUpdates(now: () => number = Date.now) {
  // The launch check is the native one, so the first foreground check waits a full interval.
  const lastCheck = useRef(now());
  useAppActive(() => {
    if (now() - lastCheck.current < OTA_CHECK_INTERVAL_MS) return;
    lastCheck.current = now();
    void downloadUpdateIfAny();
  });
}
