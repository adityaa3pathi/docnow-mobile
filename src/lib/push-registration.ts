/**
 * Which push token this phone last registered, and for whom. Kept free of expo-notifications so
 * sign-out (lib/auth) can unregister without loading the notifications native module.
 */
import * as SecureStore from 'expo-secure-store';

import { api } from '@/lib/api';
import { reportError } from '@/lib/report';
import { USER_SECURE_KEYS } from '@/lib/storage-keys';

const REGISTRATION_KEY = USER_SECURE_KEYS.pushRegistration;
const UNREGISTER_TIMEOUT_MS = 5_000;

export interface Registration {
    token: string;
    userId: string;
    /** The app version sent with it (P14); null when the build has none. */
    appVersion?: string | null;
    /** When it was last sent, in ms. */
    sentAt?: number;
}

/** The server marks the phone as seen on each registration, so it is refreshed this often. */
export const REFRESH_MS = 12 * 60 * 60_000;

/**
 * A token is sent again when it, the signed-in account or the app version has changed, or when the
 * last send is older than REFRESH_MS. A record from before P14 (no version, no time) is re-sent once.
 */
export function needsRegistration(cached: Registration | null, next: Pick<Registration, 'token' | 'userId' | 'appVersion'>, now = Date.now()): boolean {
    if (!cached || cached.token !== next.token || cached.userId !== next.userId) return true;
    if ((cached.appVersion ?? null) !== (next.appVersion ?? null)) return true;
    return typeof cached.sentAt !== 'number' || now - cached.sentAt >= REFRESH_MS || now < cached.sentAt;
}

export async function readRegistration(): Promise<Registration | null> {
    try {
        const raw = await SecureStore.getItemAsync(REGISTRATION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<Registration>;
        if (typeof parsed.token !== 'string' || typeof parsed.userId !== 'string') return null;
        return {
            token: parsed.token,
            userId: parsed.userId,
            appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : null,
            ...(typeof parsed.sentAt === 'number' ? { sentAt: parsed.sentAt } : {}),
        };
    } catch {
        return null;
    }
}

export async function saveRegistration(reg: Registration): Promise<void> {
    await SecureStore.setItemAsync(REGISTRATION_KEY, JSON.stringify(reg));
}

let generation = 0;
/** Bumped on every clear, so a registration that was still running at sign-out doesn't save afterwards. */
export const registrationGeneration = () => generation;

/** Forgets the cached registration so the next account on this phone registers afresh. */
export async function clearPushRegistration(): Promise<void> {
    generation++;
    await SecureStore.deleteItemAsync(REGISTRATION_KEY).catch(() => {});
}

/**
 * Tells the server to stop notifying this phone. Must run during sign-out while the session is
 * still valid. Best effort and bounded, so sign-out never hangs offline; the local cache is
 * cleared either way, and the server moves the token when the next account signs in.
 */
export async function unregisterPushToken(): Promise<'removed' | 'none' | 'failed'> {
    const reg = await readRegistration();
    if (!reg) return 'none';
    try {
        await api.delete('/api/profile/push-token', { data: { token: reg.token }, timeout: UNREGISTER_TIMEOUT_MS });
        return 'removed';
    } catch (e) {
        // Sign-out goes on; the server may keep notifying this phone until the next account registers.
        reportError(e, { area: 'push', level: 'warning', tags: { push_result: 'failed', push_reason: 'unregister' } });
        return 'failed';
    } finally {
        await clearPushRegistration();
    }
}
