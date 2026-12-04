/**
 * Push notifications: Android channels, permission, Expo push token registration and the
 * foreground presentation rule. Navigation lives in `useNotifications`; links in `deep-links.ts`.
 */
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import {
    AndroidAudioUsage,
    AndroidImportance,
    AndroidNotificationVisibility,
    IosAuthorizationStatus,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from '@/lib/api';
import { appVersion } from '@/lib/app-version';
import { targetFromNotificationData } from '@/lib/deep-links';
import { needsRegistration, readRegistration, REFRESH_MS, registrationGeneration, saveRegistration } from '@/lib/push-registration';
import { reportError, reportIssue } from '@/lib/report';

export { deepLinkPath, deepLinkUrl, parseDeepLink, pushTarget, targetFromNotificationData, type DeepLinkTarget } from '@/lib/deep-links';
export { clearPushRegistration, needsRegistration, unregisterPushToken } from '@/lib/push-registration';

export const CHANNEL_IDS = {
    call: 'teleconsult-call',
    clinical: 'prescriptions-reports',
    reminders: 'reminders',
    /** P14 campaigns: offers need the person's opt-in; updates go to everyone (outages, holiday hours). */
    offers: 'offers',
    updates: 'updates',
} as const;

export type ChannelId = (typeof CHANNEL_IDS)[keyof typeof CHANNEL_IDS];

/** Bundled via the expo-notifications config plugin; Android fixes a channel's sound at creation. */
export const CALL_SOUND = 'teleconsult_call.wav';

/**
 * Calls ring loud and show on the lock screen (their text never names a patient). Clinical and
 * reminder alerts stay PRIVATE so a locked phone does not reveal health details.
 */
export const ANDROID_CHANNELS: Record<ChannelId, Notifications.NotificationChannelInput> = {
    [CHANNEL_IDS.call]: {
        name: 'Consultation calls',
        description: 'Heads-up alerts when your patient or doctor is waiting in the video room',
        importance: AndroidImportance.MAX,
        sound: CALL_SOUND,
        enableVibrate: true,
        vibrationPattern: [0, 400, 200, 400, 200, 800],
        lightColor: '#4b2192',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        audioAttributes: { usage: AndroidAudioUsage.NOTIFICATION_COMMUNICATION_REQUEST },
        showBadge: true,
    },
    [CHANNEL_IDS.clinical]: {
        name: 'Prescriptions & lab reports',
        description: 'When a prescription is issued or a lab report is ready',
        importance: AndroidImportance.HIGH,
        sound: 'default',
        enableVibrate: true,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#4b2192',
        lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
    },
    [CHANNEL_IDS.reminders]: {
        name: 'Reminders',
        // Android shows the new name and description on the next app start (the channel's id stays the same).
        description: 'Before your consultation, the day before a follow-up, and at your medicine times (if you turn them on)',
        importance: AndroidImportance.DEFAULT,
        sound: 'default',
        lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
        showBadge: true,
    },
    // Campaign channels are separate from the clinical ones, so muting offers never mutes a prescription.
    [CHANNEL_IDS.offers]: {
        name: 'Offers and health packages',
        description: 'Discounts and health packages, only if you turned them on in Profile › Notifications',
        importance: AndroidImportance.DEFAULT,
        sound: null,
        enableVibrate: false,
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        showBadge: false,
    },
    [CHANNEL_IDS.updates]: {
        name: 'DocNow updates',
        description: 'Service news such as holiday lab timings or an outage',
        importance: AndroidImportance.DEFAULT,
        sound: 'default',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        showBadge: false,
    },
};

/** Campaign pushes (offers and updates) are quieter in the app: no haptic, a shorter toast. */
export const isCampaignChannel = (id: ChannelId | null) => id === CHANNEL_IDS.offers || id === CHANNEL_IDS.updates;

const supported = () => Platform.OS === 'android' || Platform.OS === 'ios';

/** Android 13+ shows the permission prompt only once a channel exists, so this runs before any request. */
export async function setupNotificationChannels(): Promise<void> {
    if (Platform.OS !== 'android') return;
    await Promise.all(
        Object.entries(ANDROID_CHANNELS).map(([id, channel]) => Notifications.setNotificationChannelAsync(id, channel)),
    );
}

export type PermissionState = 'granted' | 'undetermined' | 'denied' | 'unsupported';

function toState(p: Notifications.NotificationPermissionsStatus): PermissionState {
    if (p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL) return 'granted';
    return p.canAskAgain ? 'undetermined' : 'denied';
}

export async function getPermissionState(): Promise<PermissionState> {
    if (!supported() || !Device.isDevice) return 'unsupported';
    try {
        return toState(await Notifications.getPermissionsAsync());
    } catch {
        return 'unsupported';
    }
}

/** Shows the OS prompt. Call only from a user action (see NotificationPrompt), never on app start. */
export async function requestPermission(): Promise<PermissionState> {
    if (!supported() || !Device.isDevice) return 'unsupported';
    try {
        await setupNotificationChannels();
        return toState(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: true } }));
    } catch {
        return 'unsupported';
    }
}

/** The channel a notification was posted to: the payload's `channelId`, else the Android trigger's. */
export function channelOf(notification: Notifications.Notification): ChannelId | null {
    const fromData = (notification.request.content.data as { channelId?: unknown } | undefined)?.channelId;
    const fromTrigger = (notification.request.trigger as { channelId?: unknown } | null)?.channelId;
    const id = typeof fromData === 'string' ? fromData : typeof fromTrigger === 'string' ? fromTrigger : null;
    return (Object.values(CHANNEL_IDS) as string[]).includes(id ?? '') ? (id as ChannelId) : null;
}

/**
 * While the app is open the system banner is replaced by our in-app toast, so it is not shown
 * twice. Calls still ring, because a waiting patient must not be missed.
 */
export function foregroundBehavior(notification: Notifications.Notification): Notifications.NotificationBehavior {
    return {
        shouldShowBanner: false,
        shouldShowList: true,
        shouldPlaySound: channelOf(notification) === CHANNEL_IDS.call,
        shouldSetBadge: false,
    };
}

export function configureForegroundHandler() {
    if (!supported()) return;
    Notifications.setNotificationHandler({ handleNotification: async (n) => foregroundBehavior(n) });
}

// ── Push payloads from the server dispatcher ────────────

/**
 * `data` of a push sent by the server: consultation pushes (including P12's FOLLOW_UP_DUE, MEDICINE_DUE and REFILL_DUE) carry
 * `{ url, channelId, kind, consultationId }`; lab report pushes carry `{ url, channelId, type: 'LAB_REPORT_READY', reportId }`;
 * P14 campaign pushes carry `{ url, channelId: 'offers' | 'updates', kind: 'campaign', campaignId, deliveryId }`.
 */
export interface PushData {
    url?: string;
    channelId?: string;
    kind?: string;
    consultationId?: string;
    type?: string;
    reportId?: string;
    campaignId?: string;
    deliveryId?: string;
}

/** The campaign delivery a tapped push came from, so the open can be counted. */
export function deliveryIdOf(data: unknown): string | null {
    if (!data || typeof data !== 'object') return null;
    const { kind, deliveryId } = data as PushData;
    return kind === 'campaign' && typeof deliveryId === 'string' && UUID.test(deliveryId) ? deliveryId : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reported = new Set<string>();

/**
 * Counts a campaign open, once per delivery: a foreground push is both a toast and a tray entry,
 * and opening both must not count twice. Fire and forget: a failed post never blocks the screen.
 */
export function reportOpened(data: unknown): void {
    const deliveryId = deliveryIdOf(data);
    if (!deliveryId || reported.has(deliveryId)) return;
    reported.add(deliveryId);
    api.post('/api/notifications/opened', { deliveryId }).catch(() => reported.delete(deliveryId));
}

/**
 * React Query keys a push makes stale, so the screen it is about refreshes at once instead of
 * waiting for its next poll. The link decides whose screen: doctor links refresh the doctor's view.
 */
export function queryKeysForPush(data: unknown): (readonly string[])[] {
    if (!data || typeof data !== 'object') return [];
    const { kind, consultationId, type, reportId } = data as PushData;
    if (type === 'LAB_REPORT_READY' && typeof reportId === 'string' && reportId) return [['reports', 'detail', reportId]];
    if (typeof consultationId !== 'string' || !consultationId) return [];
    if (targetFromNotificationData(data)?.kind === 'doctor-consultation') {
        return [['doctor', 'consultation', consultationId], ['doctor', 'consultations']];
    }
    const keys: (readonly string[])[] = [['consult', 'bookings']];
    if (kind === 'PRESCRIPTION_ISSUED') keys.push(['consult', 'prescription', consultationId]);
    return keys;
}

// ── Push token registration ─────────────────────────────

/**
 * On return to the app: re-registers only when the last send for this account and version is
 * older than REFRESH_MS, checked from the local record before touching the native token APIs.
 */
export async function refreshPushToken(userId: string): Promise<RegistrationResult> {
    const cached = await readRegistration();
    const fresh =
        cached?.userId === userId &&
        (cached.appVersion ?? null) === appVersion() &&
        typeof cached.sentAt === 'number' &&
        Date.now() - cached.sentAt < REFRESH_MS &&
        Date.now() >= cached.sentAt;
    return fresh ? 'unchanged' : registerPushToken(userId);
}

/**
 * This build's version, sent with the token: the server sends campaigns only to versions that have
 * the offers/updates channels and links (its `minAppVersion`).
 */
export { appVersion };

function projectId(): string | null {
    const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
    return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

export type RegistrationResult = 'registered' | 'unchanged' | 'unavailable' | 'failed';

let inFlight: { userId: string; promise: Promise<RegistrationResult> } | null = null;

/**
 * Sends this device's Expo push token to the server when the token, account or app version changes,
 * and again at most every 12 hours (the server's "opened the app lately" filter reads that).
 * Never prompts: without permission it returns `unavailable`. Concurrent calls share one request.
 */
export function registerPushToken(userId: string): Promise<RegistrationResult> {
    if (inFlight?.userId === userId) return inFlight.promise;
    const startedIn = registrationGeneration();
    const promise = (async (): Promise<RegistrationResult> => {
        const permission = await getPermissionState();
        if (permission !== 'granted') {
            // Usually the person's own choice, so only a note, once per run.
            reportIssue('Push registration unavailable: no permission', {
                area: 'push',
                level: permission === 'unsupported' ? 'warning' : 'info',
                tags: { push_result: 'unavailable', push_reason: `permission_${permission}` },
                once: `push-unavailable-${permission}`,
            });
            return 'unavailable';
        }
        const id = projectId();
        if (!id) {
            // A build without the EAS project id can never receive pushes.
            reportIssue('Push registration unavailable: no EAS project id', {
                area: 'push',
                tags: { push_result: 'unavailable', push_reason: 'no_project_id' },
                once: 'push-unavailable-project',
            });
            return 'unavailable';
        }
        let stage: 'token' | 'server' = 'token';
        try {
            const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
            const version = appVersion();
            const now = Date.now();
            if (!needsRegistration(await readRegistration(), { token, userId, appVersion: version }, now)) return 'unchanged';
            stage = 'server';
            await api.post('/api/profile/push-token', { token, platform: Platform.OS, ...(version ? { appVersion: version } : {}) });
            // Signed out while this was running: the record belongs to nobody now.
            if (registrationGeneration() !== startedIn) return 'failed';
            await saveRegistration({ token, userId, appVersion: version, sentAt: now });
            return 'registered';
        } catch (e) {
            reportError(e, {
                area: 'push',
                level: 'warning',
                tags: { push_result: 'failed', push_reason: stage === 'token' ? 'expo_token' : 'server' },
                once: `push-failed-${stage}`,
            });
            return 'failed';
        }
    })().finally(() => {
        inFlight = null;
    });
    inFlight = { userId, promise };
    return promise;
}

