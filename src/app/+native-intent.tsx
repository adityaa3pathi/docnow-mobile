import { deepLinkPath, isPurchaseStep, parseDeepLink } from '@/lib/deep-links';

/**
 * Rewrites public `docnow://` links (push payloads, SMS, WhatsApp) to in-app routes before the
 * router sees them. Anything outside the contract passes through untouched.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const target = parseDeepLink(path);
    if (target) return deepLinkPath(target);
    // An outside link must not land mid-purchase: checkout and its confirmation need app state.
    return isPurchaseStep(path) ? '/tests/cart' : path;
  } catch {
    return path;
  }
}
