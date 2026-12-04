/**
 * Forced update. The server's public GET /api/app-config names the oldest build it still supports
 * on each platform. A build below that shows a full-screen "Please update" screen.
 *
 * Fail open: no answer, a malformed answer, an unknown platform or an unreadable version all let
 * the person in. Only a clear "this build is too old" blocks.
 */
import { Platform } from 'react-native';

import { api } from '@/lib/api';
import { appVersion, isBelowMinimum } from '@/lib/app-version';

export type MobilePlatform = 'ios' | 'android';

export type AppConfig = {
    minSupportedVersion: Record<MobilePlatform, string | null>;
    storeUrl: Record<MobilePlatform, string | null>;
};

/** Used when the server names no store link. iOS has none until the App Store listing exists. */
export const FALLBACK_STORE_URL: Record<MobilePlatform, string | null> = {
    android: 'https://play.google.com/store/apps/details?id=in.docnow.app',
    ios: null,
};

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const https = (v: unknown) => {
    const s = text(v);
    return s && /^https:\/\//i.test(s) ? s : null;
};

/** Reads the server's answer. Anything missing or of the wrong type becomes null. */
export function parseAppConfig(body: unknown): AppConfig {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const min = raw.minSupportedVersion && typeof raw.minSupportedVersion === 'object' ? (raw.minSupportedVersion as Record<string, unknown>) : {};
    const store = raw.storeUrl && typeof raw.storeUrl === 'object' ? (raw.storeUrl as Record<string, unknown>) : {};
    return {
        minSupportedVersion: { ios: text(min.ios), android: text(min.android) },
        storeUrl: { ios: https(store.ios), android: https(store.android) },
    };
}

export async function fetchAppConfig(signal?: AbortSignal): Promise<AppConfig> {
    return parseAppConfig((await api.get('/api/app-config', { signal })).data);
}

export function currentPlatform(): MobilePlatform | null {
    return Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null;
}

export type UpdateVerdict = { required: false } | { required: true; storeUrl: string | null; minimum: string };

/** Whether this build must update, given the server's answer. */
export function updateVerdict(
    config: AppConfig | null | undefined,
    platform: MobilePlatform | null = currentPlatform(),
    running: string | null = appVersion(),
): UpdateVerdict {
    if (!config || !platform) return { required: false };
    const minimum = config.minSupportedVersion[platform];
    if (!minimum || !isBelowMinimum(running, minimum)) return { required: false };
    return { required: true, minimum, storeUrl: config.storeUrl[platform] ?? FALLBACK_STORE_URL[platform] };
}
