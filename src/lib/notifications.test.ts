import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { redirectSystemPath } from '@/app/+native-intent';
import { api } from '@/lib/api';
import {
    ANDROID_CHANNELS,
    CALL_SOUND,
    CHANNEL_IDS,
    deepLinkPath,
    deepLinkUrl,
    deliveryIdOf,
    foregroundBehavior,
    isCampaignChannel,
    needsRegistration,
    parseDeepLink,
    pushTarget,
    queryKeysForPush,
    refreshPushToken,
    registerPushToken,
    reportOpened,
    requestPermission,
    setupNotificationChannels,
    targetFromNotificationData,
    unregisterPushToken,
} from './notifications';
import { clearPushRegistration } from './push-registration';
import { reportError, reportIssue } from './report';

const platform = vi.hoisted(() => ({ OS: 'android' as 'android' | 'ios' | 'web' }));
const store = vi.hoisted(() => new Map<string, string>());
const config = vi.hoisted(() => ({ version: '1.1.0' as string | undefined }));

vi.mock('react-native', () => ({ Platform: platform }));

vi.mock('expo-device', () => ({ isDevice: true }));

vi.mock('expo-constants', () => ({
    default: {
        get expoConfig() {
            return { version: config.version, extra: { eas: { projectId: 'project-123' } } };
        },
        easConfig: null,
    },
}));

vi.mock('@/lib/api', () => ({ api: { post: vi.fn(), delete: vi.fn() } }));

vi.mock('@/lib/report', () => ({ reportError: vi.fn(), reportIssue: vi.fn() }));

vi.mock('expo-notifications', () => ({
    AndroidImportance: { DEFAULT: 5, HIGH: 6, MAX: 7 },
    AndroidNotificationVisibility: { PUBLIC: 1, PRIVATE: 2 },
    AndroidAudioUsage: { NOTIFICATION_COMMUNICATION_REQUEST: 7 },
    IosAuthorizationStatus: { PROVISIONAL: 3 },
    setNotificationChannelAsync: vi.fn(),
    getPermissionsAsync: vi.fn(),
    requestPermissionsAsync: vi.fn(),
    getExpoPushTokenAsync: vi.fn(),
    setNotificationHandler: vi.fn(),
}));

const UUID = '3f2b8c1e-9a4d-4b7e-8f61-2c5d9e0a7b13';
const granted = { granted: true, canAskAgain: true, status: 'granted' } as unknown as Notifications.NotificationPermissionsStatus;
const notGranted = (canAskAgain: boolean) =>
    ({ granted: false, canAskAgain, status: canAskAgain ? 'undetermined' : 'denied' }) as unknown as Notifications.NotificationPermissionsStatus;

const notification = (data: Record<string, unknown>, channelId?: string) =>
    ({
        request: { identifier: 'n1', content: { title: 't', body: 'b', data }, trigger: channelId ? { type: 'push', channelId } : null },
        date: 0,
    }) as unknown as Notifications.Notification;

beforeEach(() => {
    platform.OS = 'android';
    config.version = '1.1.0';
    vi.useRealTimers();
    store.clear();
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (k: string) => store.get(k) ?? null);
    vi.mocked(SecureStore.setItemAsync).mockImplementation(async (k: string, v: string) => void store.set(k, v));
    vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (k: string) => void store.delete(k));
    vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue(granted);
    vi.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ type: 'expo', data: 'ExponentPushToken[aaa]' });
    vi.mocked(api.post).mockResolvedValue({ data: {} });
});

describe('Android notification channels', () => {
    it('defines exactly the five DocNow channels', () => {
        expect(Object.keys(ANDROID_CHANNELS).sort()).toEqual(['offers', 'prescriptions-reports', 'reminders', 'teleconsult-call', 'updates']);
    });

    it('offers are silent and quiet, updates are DEFAULT; both are campaign channels apart from the clinical ones (P14)', () => {
        const offers = ANDROID_CHANNELS[CHANNEL_IDS.offers];
        expect(offers.importance).toBe(AndroidImportance.DEFAULT);
        expect(offers.sound).toBeNull();
        expect(offers.enableVibrate).toBe(false);
        expect(ANDROID_CHANNELS[CHANNEL_IDS.updates].importance).toBe(AndroidImportance.DEFAULT);
        expect(ANDROID_CHANNELS[CHANNEL_IDS.updates].sound).toBe('default');
        expect(isCampaignChannel('offers')).toBe(true);
        expect(isCampaignChannel('updates')).toBe(true);
        expect(isCampaignChannel('prescriptions-reports')).toBe(false);
        expect(isCampaignChannel(null)).toBe(false);
        expect(foregroundBehavior(notification({ channelId: 'offers' }))).toMatchObject({ shouldShowBanner: false, shouldPlaySound: false });
    });

    it('teleconsult-call is a MAX-importance heads-up channel with the custom ring and vibration', () => {
        const call = ANDROID_CHANNELS[CHANNEL_IDS.call];
        expect(call.importance).toBe(AndroidImportance.MAX);
        expect(call.sound).toBe(CALL_SOUND);
        expect(call.enableVibrate).toBe(true);
        expect(call.vibrationPattern?.length).toBeGreaterThan(2);
        expect(call.lockscreenVisibility).toBe(AndroidNotificationVisibility.PUBLIC);
    });

    it('prescriptions-reports is HIGH and reminders is DEFAULT, both hidden on the lock screen', () => {
        expect(ANDROID_CHANNELS[CHANNEL_IDS.clinical].importance).toBe(AndroidImportance.HIGH);
        expect(ANDROID_CHANNELS[CHANNEL_IDS.reminders].importance).toBe(AndroidImportance.DEFAULT);
        expect(ANDROID_CHANNELS[CHANNEL_IDS.clinical].lockscreenVisibility).toBe(AndroidNotificationVisibility.PRIVATE);
        expect(ANDROID_CHANNELS[CHANNEL_IDS.reminders].lockscreenVisibility).toBe(AndroidNotificationVisibility.PRIVATE);
    });

    it('registers every channel on Android and none on iOS', async () => {
        await setupNotificationChannels();
        expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledTimes(5);
        expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('teleconsult-call', ANDROID_CHANNELS['teleconsult-call']);

        vi.mocked(Notifications.setNotificationChannelAsync).mockClear();
        platform.OS = 'ios';
        await setupNotificationChannels();
        expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
    });

    it('creates channels before asking (Android 13+ only prompts once a channel exists)', async () => {
        const order: string[] = [];
        vi.mocked(Notifications.setNotificationChannelAsync).mockImplementation(async () => (order.push('channel'), null));
        vi.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => (order.push('request'), granted));
        expect(await requestPermission()).toBe('granted');
        expect(order.indexOf('request')).toBeGreaterThan(order.lastIndexOf('channel'));
    });

    it('in the foreground, the toast replaces the banner and only calls ring', () => {
        expect(foregroundBehavior(notification({}, 'teleconsult-call'))).toMatchObject({ shouldShowBanner: false, shouldPlaySound: true });
        expect(foregroundBehavior(notification({ channelId: 'reminders' }))).toMatchObject({ shouldShowBanner: false, shouldPlaySound: false });
    });
});

describe('deep-link parser', () => {
    it.each([
        [`docnow://consult/room/${UUID}`, { kind: 'consult-room', id: UUID }],
        [`docnow://consult/review/${UUID}`, { kind: 'consult-review', id: UUID }],
        [`docnow://doctor/consultations/${UUID}`, { kind: 'doctor-consultation', id: UUID }],
        [`docnow://records/prescription/${UUID}`, { kind: 'prescription', id: UUID }],
        ['docnow://records/report/rep-123', { kind: 'report', id: 'rep-123' }],
    ])('parses %s', (url, target) => {
        expect(parseDeepLink(url)).toEqual(target);
    });

    it('opens the rate-your-doctor card on the booking (P11)', () => {
        expect(deepLinkPath({ kind: 'consult-review', id: UUID })).toBe(`/consult/booking/${UUID}?review=1`);
        expect(parseDeepLink(deepLinkUrl({ kind: 'consult-review', id: UUID }))).toEqual({ kind: 'consult-review', id: UUID });
    });

    it('opens the follow-up card on the booking from the day-before reminder (P12)', () => {
        // The exact payload the server's followUpPush sends.
        const data = { url: `docnow://consult/follow-up/${UUID}`, channelId: 'reminders', kind: 'FOLLOW_UP_DUE', consultationId: UUID };
        expect(targetFromNotificationData(data)).toEqual({ kind: 'follow-up', id: UUID });
        expect(deepLinkPath({ kind: 'follow-up', id: UUID })).toBe(`/consult/booking/${UUID}?followup=1`);
        expect(parseDeepLink(deepLinkUrl({ kind: 'follow-up', id: UUID }))).toEqual({ kind: 'follow-up', id: UUID });
        expect(parseDeepLink('docnow://consult/follow-up/../x')).toBeNull();
        expect(queryKeysForPush(data)).toEqual([['consult', 'bookings']]);
    });

    it('opens the medicine reminder card on the booking from dose and refill pushes (P12 S2)', () => {
        // The exact payload the server's dosePush and refillPush send.
        for (const kind of ['MEDICINE_DUE', 'REFILL_DUE']) {
            const data = { url: `docnow://consult/medicines/${UUID}`, channelId: 'reminders', kind, consultationId: UUID };
            expect(targetFromNotificationData(data)).toEqual({ kind: 'medicines', id: UUID });
            expect(queryKeysForPush(data)).toEqual([['consult', 'bookings']]);
        }
        expect(deepLinkPath({ kind: 'medicines', id: UUID })).toBe(`/consult/booking/${UUID}?medicines=1`);
        expect(parseDeepLink(deepLinkUrl({ kind: 'medicines', id: UUID }))).toEqual({ kind: 'medicines', id: UUID });
        expect(parseDeepLink('docnow://consult/medicines/a/b')).toBeNull();
    });

    it('opens the instant-consult pages the server pushes (P10)', () => {
        expect(parseDeepLink('docnow://consult/now')).toEqual({ kind: 'consult-now' });
        expect(parseDeepLink('docnow://consult')).toEqual({ kind: 'consult-home' });
        expect(parseDeepLink('docnow://doctor')).toEqual({ kind: 'doctor-home' });
        expect(deepLinkPath({ kind: 'consult-now' })).toBe('/consult/now');
        expect(deepLinkPath({ kind: 'consult-home' })).toBe('/doctors');
        expect(deepLinkPath({ kind: 'doctor-home' })).toBe('/doctor');
        expect(deepLinkUrl({ kind: 'consult-now' })).toBe('docnow://consult/now');
        expect(parseDeepLink(deepLinkUrl({ kind: 'doctor-home' }))).toEqual({ kind: 'doctor-home' });
        // Only the exact pages: a near miss is not ours.
        expect(parseDeepLink('docnow://consult/now/x')).toBeNull();
        expect(parseDeepLink('docnow://doctor/unknown')).toBeNull();
    });

    it('opens the campaign links the server allows (P14)', () => {
        const cases: [string, object, string][] = [
            ['docnow://home', { kind: 'home' }, '/'],
            ['docnow://tests', { kind: 'tests-home' }, '/tests/explore?segment=tests'],
            ['docnow://tests/profile_16', { kind: 'test', id: 'profile_16' }, '/tests/profile_16'],
            ['docnow://tests/1234', { kind: 'test', id: '1234' }, '/tests/1234'],
            ['docnow://packages/package_94', { kind: 'package', id: 'package_94' }, '/tests/package_94'],
            ['docnow://consult', { kind: 'consult-home' }, '/doctors'],
            ['docnow://consult/now', { kind: 'consult-now' }, '/consult/now'],
            ['docnow://wallet', { kind: 'wallet' }, '/account/wallet'],
            ['docnow://offers', { kind: 'offers' }, '/account/offers'],
        ];
        for (const [url, target, path] of cases) {
            expect(parseDeepLink(url)).toEqual(target);
            expect(deepLinkPath(target as never)).toBe(path);
            expect(deepLinkUrl(target as never)).toBe(url);
            expect(redirectSystemPath({ path: url, initial: true })).toBe(path);
        }
    });

    it('opens Home for a push link this version does not know, and nothing for a push without a link', () => {
        // The exact payload the server's campaign sender builds, with a link from a later release.
        const data = { url: 'docnow://rewards', channelId: 'offers', kind: 'campaign', campaignId: 'c1', deliveryId: UUID };
        expect(targetFromNotificationData(data)).toBeNull();
        expect(pushTarget(data)).toEqual({ kind: 'home' });
        expect(pushTarget({ ...data, url: 'docnow://offers' })).toEqual({ kind: 'offers' });
        expect(pushTarget({ channelId: 'updates' })).toBeNull();
        // Other pushes keep doing nothing for an odd link: a doctor must not land on patient Home.
        expect(pushTarget({ url: 'https://pay.example/x', kind: 'JOIN_NOW', consultationId: UUID })).toBeNull();
        expect(pushTarget({ url: 'docnow://doctor/later-feature/1' })).toBeNull();
        expect(pushTarget(null)).toBeNull();
        expect(queryKeysForPush(data)).toEqual([]);
    });

    it('accepts the shapes the OS and Expo hand over', () => {
        const room = { kind: 'consult-room', id: UUID };
        expect(parseDeepLink(`docnow:///consult/room/${UUID}`)).toEqual(room);
        expect(parseDeepLink(`/consult/room/${UUID}`)).toEqual(room);
        expect(parseDeepLink(`consult/room/${UUID}/`)).toEqual(room);
        expect(parseDeepLink(`docnow://consult/room/${UUID}?utm=sms#top`)).toEqual(room);
        expect(parseDeepLink(`exp://192.168.1.5:8081/--/consult/room/${UUID}`)).toEqual(room);
    });

    it('refuses anything outside the contract', () => {
        expect(parseDeepLink(`https://evil.example/consult/room/${UUID}`)).toBeNull();
        expect(parseDeepLink('docnow://consult/room/../../admin')).toBeNull();
        expect(parseDeepLink('docnow://consult/room/abc%2F..')).toBeNull();
        expect(parseDeepLink(`docnow://consult/room/${UUID}/extra`)).toBeNull();
        expect(parseDeepLink('docnow://consult/room/')).toBeNull();
        expect(parseDeepLink('docnow://tests/explore')).toBeNull();
        expect(parseDeepLink('docnow://tests/checkout')).toBeNull();
        expect(parseDeepLink('docnow://tests/profile_16/x')).toBeNull();
        expect(parseDeepLink('docnow://packages/a.b')).toBeNull();
        expect(parseDeepLink('docnow://offers/x')).toBeNull();
        expect(parseDeepLink('')).toBeNull();
        expect(parseDeepLink(undefined)).toBeNull();
    });

    it('maps each link to its in-app route, and builds the public link back', () => {
        expect(deepLinkPath({ kind: 'consult-room', id: UUID })).toBe(`/consult/booking/${UUID}?join=1`);
        expect(deepLinkPath({ kind: 'doctor-consultation', id: UUID })).toBe(`/doctor/consultations/${UUID}`);
        expect(deepLinkPath({ kind: 'prescription', id: UUID })).toBe(`/consult/prescription/${UUID}`);
        expect(deepLinkPath({ kind: 'report', id: 'rep-123' })).toBe('/records/report/rep-123');
        for (const kind of ['consult-room', 'doctor-consultation', 'prescription', 'report'] as const) {
            expect(parseDeepLink(deepLinkUrl({ kind, id: UUID }))).toEqual({ kind, id: UUID });
        }
    });

    it('never lets an outside link open the checkout steps', () => {
        expect(redirectSystemPath({ path: 'docnow://tests/checkout', initial: true })).toBe('/tests');
        expect(redirectSystemPath({ path: 'https://docnow.in/tests/confirmation?bookingId=x', initial: false })).toBe('/tests');
    });

    it('rewrites incoming system links and leaves others for the router', () => {
        expect(redirectSystemPath({ path: `docnow://doctor/consultations/${UUID}`, initial: true })).toBe(`/doctor/consultations/${UUID}`);
        expect(redirectSystemPath({ path: 'docnow://tests/explore', initial: false })).toBe('docnow://tests/explore');
    });

    it('reads the link from a push payload', () => {
        expect(targetFromNotificationData({ url: `docnow://records/prescription/${UUID}` })).toEqual({ kind: 'prescription', id: UUID });
        expect(targetFromNotificationData({ url: 42 })).toBeNull();
        expect(targetFromNotificationData(null)).toBeNull();
    });
});

describe('push token registration', () => {
    it('re-sends when the token, account or app version changes, or every 12 hours', () => {
        const now = 1_000_000_000_000;
        const sent = { token: 'a', userId: 'u', appVersion: '1.1.0', sentAt: now };
        const next = { token: 'a', userId: 'u', appVersion: '1.1.0' };
        expect(needsRegistration(null, next, now)).toBe(true);
        expect(needsRegistration(sent, next, now + 60_000)).toBe(false);
        expect(needsRegistration(sent, { ...next, token: 'b' }, now)).toBe(true);
        expect(needsRegistration(sent, { ...next, userId: 'v' }, now)).toBe(true);
        expect(needsRegistration(sent, { ...next, appVersion: '1.2.0' }, now)).toBe(true);
        expect(needsRegistration(sent, next, now + 12 * 3_600_000)).toBe(true);
        // A clock moved backwards doesn't freeze it, and a record from before P14 is sent once more.
        expect(needsRegistration(sent, next, now - 60_000)).toBe(true);
        expect(needsRegistration({ token: 'a', userId: 'u' }, next, now)).toBe(true);
    });

    it('sends the app version with the token, and leaves it out when the build has none', async () => {
        expect(await registerPushToken('user-1')).toBe('registered');
        expect(api.post).toHaveBeenCalledWith('/api/profile/push-token', { token: 'ExponentPushToken[aaa]', platform: 'android', appVersion: '1.1.0' });
        expect(JSON.parse(store.get('docnow_push_registration')!)).toMatchObject({ appVersion: '1.1.0', sentAt: expect.any(Number) });

        vi.mocked(api.post).mockClear();
        config.version = 'dev';
        expect(await registerPushToken('user-1')).toBe('registered');
        expect(api.post).toHaveBeenCalledWith('/api/profile/push-token', { token: 'ExponentPushToken[aaa]', platform: 'android' });
    });

    it('re-sends after 12 hours so the server knows the app is still used', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
        expect(await registerPushToken('user-1')).toBe('registered');
        vi.setSystemTime(new Date('2026-12-03T19:59:00Z'));
        expect(await registerPushToken('user-1')).toBe('unchanged');
        vi.setSystemTime(new Date('2026-12-03T20:00:00Z'));
        expect(await registerPushToken('user-1')).toBe('registered');
        expect(api.post).toHaveBeenCalledTimes(2);
    });

    it('on return to the app, skips the native token calls while the last send is fresh', async () => {
        expect(await registerPushToken('user-1')).toBe('registered');
        vi.mocked(Notifications.getExpoPushTokenAsync).mockClear();
        expect(await refreshPushToken('user-1')).toBe('unchanged');
        expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
        expect(await refreshPushToken('user-2')).toBe('registered');
        config.version = '1.2.0';
        expect(await refreshPushToken('user-2')).toBe('registered');
    });

    it('does not save a registration that was still running at sign-out', async () => {
        let release!: () => void;
        vi.mocked(api.post).mockImplementationOnce(() => new Promise((r) => (release = () => r({ data: {} }))));
        const pending = registerPushToken('user-1');
        await new Promise((r) => setTimeout(r, 0));
        await clearPushRegistration();
        release();
        expect(await pending).toBe('failed');
        expect(store.size).toBe(0);
    });

    it('registers once, then skips the network while nothing changed', async () => {
        expect(await registerPushToken('user-1')).toBe('registered');
        expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'project-123' });

        expect(await registerPushToken('user-1')).toBe('unchanged');
        expect(api.post).toHaveBeenCalledTimes(1);

        expect(await registerPushToken('user-2')).toBe('registered');
        expect(api.post).toHaveBeenCalledTimes(2);
    });

    it('shares one request between concurrent callers', async () => {
        const [a, b] = await Promise.all([registerPushToken('user-1'), registerPushToken('user-1')]);
        expect([a, b]).toEqual(['registered', 'registered']);
        expect(api.post).toHaveBeenCalledTimes(1);
    });

    it('never prompts and never sends without permission', async () => {
        vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue(notGranted(true));
        expect(await registerPushToken('user-1')).toBe('unavailable');
        expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
        expect(api.post).not.toHaveBeenCalled();
    });

    it('does not cache a failed registration, so the next launch retries', async () => {
        vi.mocked(api.post).mockRejectedValueOnce(new Error('404'));
        expect(await registerPushToken('user-1')).toBe('failed');
        expect(store.size).toBe(0);
        expect(await registerPushToken('user-1')).toBe('registered');
    });
});

describe('reporting registrations that did not go through', () => {
    beforeEach(() => {
        vi.mocked(reportError).mockClear();
        vi.mocked(reportIssue).mockClear();
    });

    it("reports 'unavailable' without permission as a note, once per run, without changing the result", async () => {
        vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue(notGranted(false));
        expect(await registerPushToken('user-1')).toBe('unavailable');
        expect(reportIssue).toHaveBeenCalledWith(expect.any(String), {
            area: 'push',
            level: 'info',
            tags: { push_result: 'unavailable', push_reason: 'permission_denied' },
            once: 'push-unavailable-denied',
        });
    });

    it("reports 'failed' when the server refuses the token", async () => {
        const error = new Error('Request failed with status code 500');
        vi.mocked(api.post).mockRejectedValueOnce(error);
        expect(await registerPushToken('user-1')).toBe('failed');
        expect(reportError).toHaveBeenCalledWith(error, expect.objectContaining({ area: 'push', tags: { push_result: 'failed', push_reason: 'server' } }));
    });

    it("reports 'failed' when Expo will not issue a token", async () => {
        vi.mocked(Notifications.getExpoPushTokenAsync).mockRejectedValueOnce(new Error('no FCM'));
        expect(await registerPushToken('user-1')).toBe('failed');
        expect(reportError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ tags: { push_result: 'failed', push_reason: 'expo_token' } }));
    });

    it('reports nothing when registration works or nothing changed', async () => {
        expect(await registerPushToken('user-1')).toBe('registered');
        expect(await registerPushToken('user-1')).toBe('unchanged');
        expect(reportError).not.toHaveBeenCalled();
        expect(reportIssue).not.toHaveBeenCalled();
    });

    it('reports a sign-out that could not unregister, and sign-out still completes', async () => {
        await registerPushToken('user-1');
        vi.mocked(api.delete).mockRejectedValue(new Error('Network Error'));
        expect(await unregisterPushToken()).toBe('failed');
        expect(reportError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ tags: { push_result: 'failed', push_reason: 'unregister' } }));
    });
});

describe('server push payloads', () => {
    it('refreshes the doctor workspace and list for doctor links', () => {
        expect(queryKeysForPush({ url: `docnow://doctor/consultations/${UUID}`, kind: 'PARTNER_WAITING', consultationId: UUID })).toEqual([
            ['doctor', 'consultation', UUID],
            ['doctor', 'consultations'],
        ]);
    });

    it('refreshes the patient bookings, and the prescription once it is issued', () => {
        expect(queryKeysForPush({ url: `docnow://consult/room/${UUID}`, kind: 'JOIN_NOW', consultationId: UUID })).toEqual([['consult', 'bookings']]);
        expect(queryKeysForPush({ url: `docnow://records/prescription/${UUID}`, kind: 'PRESCRIPTION_ISSUED', consultationId: UUID })).toEqual([
            ['consult', 'bookings'],
            ['consult', 'prescription', UUID],
        ]);
    });

    it('refreshes the report viewer when a lab report push arrives', () => {
        const data = { url: 'docnow://records/report/rep-123', channelId: 'prescriptions-reports', type: 'LAB_REPORT_READY', reportId: 'rep-123' };
        expect(queryKeysForPush(data)).toEqual([['reports', 'detail', 'rep-123']]);
        expect(targetFromNotificationData(data)).toEqual({ kind: 'report', id: 'rep-123' });
        expect(redirectSystemPath({ path: 'docnow://records/report/rep-123', initial: true })).toBe('/records/report/rep-123');
    });

    it('counts a campaign open by its delivery, and nothing else (P14)', async () => {
        const data = { url: 'docnow://offers', channelId: 'offers', kind: 'campaign', campaignId: 'c1', deliveryId: UUID };
        expect(deliveryIdOf(data)).toBe(UUID);
        expect(deliveryIdOf({ ...data, deliveryId: 'not-a-uuid' })).toBeNull();
        expect(deliveryIdOf({ ...data, kind: 'JOIN_NOW' })).toBeNull();
        // A test send from the composer carries no delivery.
        expect(deliveryIdOf({ ...data, deliveryId: undefined })).toBeNull();

        reportOpened(data);
        expect(api.post).toHaveBeenCalledWith('/api/notifications/opened', { deliveryId: UUID });
        vi.mocked(api.post).mockClear();
        // The toast and the tray entry of one push count once.
        reportOpened(data);
        reportOpened({ url: `docnow://consult/room/${UUID}`, kind: 'JOIN_NOW', consultationId: UUID });
        expect(api.post).not.toHaveBeenCalled();

        // Fire and forget: a failed post never throws into the tap handler, and a later tap retries.
        const other = { ...data, deliveryId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d' };
        vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
        expect(() => reportOpened(other)).not.toThrow();
        await new Promise((r) => setTimeout(r, 0));
        reportOpened(other);
        expect(api.post).toHaveBeenCalledTimes(2);
    });

    it('ignores payloads that are not from the dispatcher', () => {
        expect(queryKeysForPush({ url: 'docnow://consult/room/x' })).toEqual([]);
        expect(queryKeysForPush('hello')).toEqual([]);
        expect(queryKeysForPush(null)).toEqual([]);
    });
});

describe('unregistering on sign-out', () => {
    it('asks the server to forget this phone, then clears the local record', async () => {
        await registerPushToken('user-1');
        vi.mocked(api.delete).mockResolvedValue({ data: {} });
        expect(await unregisterPushToken()).toBe('removed');
        expect(api.delete).toHaveBeenCalledWith('/api/profile/push-token', expect.objectContaining({ data: { token: 'ExponentPushToken[aaa]' } }));
        expect(store.size).toBe(0);
    });

    it('still clears locally when offline, so sign-out never hangs or fails', async () => {
        await registerPushToken('user-1');
        vi.mocked(api.delete).mockRejectedValue(new Error('Network Error'));
        expect(await unregisterPushToken()).toBe('failed');
        expect(store.size).toBe(0);
    });

    it('makes no call when this phone never registered', async () => {
        expect(await unregisterPushToken()).toBe('none');
        expect(api.delete).not.toHaveBeenCalled();
    });
});
