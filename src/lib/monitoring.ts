/**
 * Crash and error reporting (Sentry). Everything in the app reports through this file, so the
 * privacy rules live in one place: an event carries the user id, app version, platform and the
 * error itself. Never names, phone numbers, health data, request bodies or query strings.
 *
 * With no EXPO_PUBLIC_SENTRY_DSN (local runs, tests) nothing is started and every call is a no-op.
 */
import * as Sentry from '@sentry/react-native';
import { isAxiosError } from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

let started = false;

/** app.json `version`, the same value the store shows. */
export function appVersion(): string | null {
    const v = Constants.expoConfig?.version;
    return typeof v === 'string' && v ? v : null;
}

/** The EAS build profile (set in app.config.ts at build time); development for local runs. */
function environment(): string {
    if (__DEV__) return 'development';
    const profile = (Constants.expoConfig?.extra as { buildProfile?: unknown } | undefined)?.buildProfile;
    return typeof profile === 'string' && profile ? profile : 'production';
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LONG_NUMBER = /\d{6,}/g;

/**
 * A URL reduced to its path, with ids and long numbers (phone numbers, order ids) replaced, so
 * events about the same endpoint group together and carry nothing personal.
 */
export function safePath(url: string | undefined | null): string {
    if (!url) return '';
    let path = url;
    try {
        path = new URL(url, 'http://x').pathname;
    } catch {
        path = url.split(/[?#]/)[0];
    }
    return path.replace(UUID, ':id').replace(LONG_NUMBER, ':n');
}

/**
 * Axios errors hold the request config, headers (the bearer token) and body (payment signatures,
 * notes). Only the method, path and status leave the phone.
 */
export function toReportable(error: unknown): Error {
    if (isAxiosError(error)) {
        const method = (error.config?.method ?? 'get').toUpperCase();
        const status = error.response?.status;
        const out = new Error(`${method} ${safePath(error.config?.url)} ${status ? `failed with ${status}` : `failed: ${error.code ?? 'network error'}`}`);
        out.name = 'ApiError';
        if (error.stack) out.stack = error.stack;
        return out;
    }
    if (error instanceof Error) return error;
    return new Error(typeof error === 'string' ? error : 'Unknown error');
}

type Extras = Record<string, string | number | boolean | null | undefined>;

/** Removes what an event must never carry, whatever added it. Exported for tests. */
export function scrubEvent<E extends Sentry.ErrorEvent>(event: E): E {
    if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
    if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.query_string;
        if (event.request.url) event.request.url = safePath(event.request.url);
    }
    if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Sentry.Breadcrumb => b !== null);
    return event;
}

/** Console lines can print anything, so they are dropped; HTTP breadcrumbs keep method, path and status. */
export function scrubBreadcrumb(crumb: Sentry.Breadcrumb): Sentry.Breadcrumb | null {
    if (crumb.category === 'console') return null;
    if (crumb.category === 'xhr' || crumb.category === 'fetch') {
        const data = crumb.data ?? {};
        return { ...crumb, data: { method: data.method, status_code: data.status_code, url: safePath(data.url as string | undefined) } };
    }
    return crumb;
}

export function initMonitoring(): void {
    // Read here, not at import, so tests can set it. Expo inlines EXPO_PUBLIC_ values at build time.
    const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
    if (started || !dsn) return;
    started = true;
    Sentry.init({
        dsn,
        environment: environment(),
        sendDefaultPii: false,
        attachScreenshot: false,
        attachViewHierarchy: false,
        reportAccessibilityIdentifier: false,
        enableCaptureFailedRequests: false,
        beforeSend: (event) => scrubEvent(event),
        beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    });
    Sentry.setTags({ app_version: appVersion() ?? 'unknown', platform: Platform.OS });
}

/** The signed-in account, by id only. Pass null on sign-out. */
export function setMonitoringUser(userId: string | null): void {
    if (!started) return;
    Sentry.setUser(userId ? { id: userId } : null);
}

/**
 * Reports a caught error. `where` names the place it happened (it becomes a tag to filter on);
 * extras must be plain facts (a status code, a result), never personal or health data.
 */
export function reportError(error: unknown, where: string, extras?: Extras): void {
    if (!started) return;
    Sentry.captureException(toReportable(error), { tags: { where }, extra: extras });
}

/** Reports something that went wrong without an exception, such as a failed push registration. */
export function reportIssue(message: string, where: string, extras?: Extras): void {
    if (!started) return;
    Sentry.captureMessage(message, { level: 'warning', tags: { where }, extra: extras });
}
