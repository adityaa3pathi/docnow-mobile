/**
 * Crash and error reporting (Sentry). Every report from the app goes through this file, so the
 * privacy rules live in one place:
 *
 * - The user is known by id only: never a name, phone number, email or health data.
 * - Request and response bodies, query strings, headers and tokens never leave the phone. Our axios
 *   calls go to /api/... with patient data, so an API error is reported as method, path and status.
 * - beforeSend and beforeBreadcrumb below enforce this on everything the SDK collects as well.
 *
 * A build without EXPO_PUBLIC_SENTRY_DSN, a development build and the tests send nothing: Sentry is
 * never initialised and every function here does nothing.
 */
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { appVersion } from '@/lib/app-version';

type Breadcrumb = Sentry.Breadcrumb;
type ErrorEvent = Sentry.ErrorEvent;

/** Where in the app a report comes from; a tag, so alerts can single out calls and payments. */
export type ReportArea = 'app' | 'call' | 'checkout' | 'payment' | 'push' | 'query' | 'route';

export interface ReportContext {
    area: ReportArea;
    /** Short, fixed values only (a result code, a status); never anything a person typed or owns. */
    tags?: Record<string, string | number | boolean | null | undefined>;
    level?: 'fatal' | 'error' | 'warning' | 'info';
    /** Report this at most once per app run (for checks that repeat on every return to the app). */
    once?: string;
    /** React's component stack from an error boundary. */
    componentStack?: string;
}

export interface ReportEnv {
    dsn: string | undefined;
    dev: boolean;
    test: boolean;
    buildProfile: string;
}

// ── Scrubbing ─────────────────────────────────────────────

const REDACTED = '[redacted]';
const MAX_STRING = 300;

/** Object keys whose values are never sent, at any depth. */
const SENSITIVE_KEY =
    /pass(word)?|secret|token|auth|cookie|session|otp|pin\b|signature|razorpay|card|upi|vpa|email|phone|mobile|contact|name|address|pincode|zip|lat|long|location|dob|birth|age|gender|patient|doctor|family|caretaker|diagnos|symptom|allerg|prescri|medicine|medication|vital|report|record|note|intake|question|message|chat|body|data|payload|params|query|headers|request|response|cookies/i;

/** Keys the SDK itself fills with harmless values; kept even though they match the list above. */
const SAFE_KEYS = new Set(['url', 'method', 'status_code', 'reason', 'level', 'category', 'type', 'from', 'to', 'state', 'screen']);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_VALUE_SECRET = /\b(token|access_?token|refresh_?token|password|otp|signature|key|secret|code)=([^&\s"']+)/gi;
// Indian mobile numbers with or without +91, and any other run of 8+ digits (account or card numbers).
const PHONE = /(\+?\d[\d\s-]{7,}\d)/g;
const URL_IN_TEXT = /\b(?:https?|wss?):\/\/[^\s"'<>]+/gi;

/** Path segments that identify a person, booking or link (ids, tokens, slugs with digits). */
function isIdentifyingSegment(segment: string): boolean {
    if (!segment) return false;
    if (/\d/.test(segment)) return true;
    if (segment.length >= 20) return true;
    if (segment.includes('@')) return true;
    return false;
}

/**
 * A URL with no query string, fragment or credentials, and every id-like path segment replaced by
 * ":id" (the guest call link's token included). Relative paths (/api/...) stay relative.
 */
export function scrubUrl(raw: string): string {
    if (typeof raw !== 'string' || !raw) return '';
    let rest = raw.trim();
    let origin = '';
    const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(rest);
    if (m) {
        const host = m[2].includes('@') ? m[2].slice(m[2].lastIndexOf('@') + 1) : m[2];
        origin = `${m[1]}${host}`;
        rest = m[3];
    }
    const path = rest.split(/[?#]/)[0];
    const clean = path
        .split('/')
        .map((s) => {
            let decoded = s;
            try {
                decoded = decodeURIComponent(s);
            } catch {
                // Keep the raw segment.
            }
            return isIdentifyingSegment(decoded) ? ':id' : s;
        })
        .join('/');
    return `${origin}${clean}`;
}

/**
 * The signed-in person's own name, phone number and email, kept in memory only, so that free text
 * (an error message) can't carry them even where no pattern would spot them.
 */
let knownPersonal: string[] = [];

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactKnown(text: string): string {
    let out = text;
    for (const value of knownPersonal) out = out.replace(new RegExp(escapeRegExp(value), 'gi'), REDACTED);
    return out;
}

/** Free text with emails, phone numbers, tokens, URLs' query strings and the user's own details taken out. */
export function scrubText(text: string): string {
    if (typeof text !== 'string') return '';
    const out = redactKnown(text)
        .replace(URL_IN_TEXT, (u) => scrubUrl(u))
        .replace(JWT, REDACTED)
        .replace(BEARER, (_m, scheme: string) => `${scheme} ${REDACTED}`)
        .replace(KEY_VALUE_SECRET, (_m, k: string) => `${k}=${REDACTED}`)
        .replace(EMAIL, REDACTED)
        .replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 8 ? REDACTED : m));
    return out.length > MAX_STRING ? `${out.slice(0, MAX_STRING)}…` : out;
}

/**
 * Keeps only plain values under keys that cannot carry personal data. Objects nest at most three
 * levels; arrays keep their length only.
 */
export function scrubData(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return scrubText(value);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return `[${value.length} items]`;
    if (typeof value !== 'object' || depth >= 3) return undefined;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        if (!SAFE_KEYS.has(key) && SENSITIVE_KEY.test(key)) continue;
        if (key === 'url' || key === 'from' || key === 'to') {
            if (typeof v === 'string') out[key] = scrubUrl(v);
            continue;
        }
        const clean = scrubData(v, depth + 1);
        if (clean === undefined) continue;
        if (clean && typeof clean === 'object' && Object.keys(clean).length === 0) continue;
        out[key] = clean;
    }
    return out;
}

const NETWORK_CATEGORIES = new Set(['xhr', 'fetch', 'http']);
/** Breadcrumbs that carry nothing personal by construction; everything else keeps its category only. */
const KNOWN_CATEGORIES = new Set(['navigation', 'app.lifecycle', 'app.state', 'device.event', 'device.orientation', 'sentry.event', 'sentry.transaction', 'docnow']);

/**
 * Network breadcrumbs keep method, path and status (no bodies, sizes, headers or query strings);
 * console output is dropped, since a logged object can hold a patient's details.
 */
export function beforeBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
    const category = crumb.category ?? '';
    if (category === 'console') return null;
    const base: Breadcrumb = { timestamp: crumb.timestamp, category: crumb.category, level: crumb.level, type: crumb.type };
    if (NETWORK_CATEGORIES.has(category)) {
        const data = (crumb.data ?? {}) as Record<string, unknown>;
        return {
            ...base,
            data: {
                ...(typeof data.method === 'string' ? { method: data.method.toUpperCase() } : {}),
                ...(typeof data.url === 'string' ? { url: scrubUrl(data.url) } : {}),
                ...(typeof data.status_code === 'number' ? { status_code: data.status_code } : {}),
            },
        };
    }
    if (KNOWN_CATEGORIES.has(category) || category.startsWith('docnow.')) {
        return {
            ...base,
            ...(crumb.message ? { message: scrubText(crumb.message) } : {}),
            ...(crumb.data ? { data: scrubData(crumb.data) as Record<string, unknown> } : {}),
        };
    }
    // Touches, custom and unknown breadcrumbs: when and what kind, nothing they contain.
    return base;
}

/** Contexts the SDK fills about the device and build. Anything else (custom contexts) is dropped. */
const KEPT_CONTEXTS = new Set(['react', 'app', 'os', 'device', 'runtime', 'react_native_context', 'ota_updates', 'expo_updates', 'trace', 'culture']);
/** Device fields that can name the owner ("Asha's iPhone") or locate them. */
const DEVICE_DROP = ['name', 'device_name', 'timezone', 'locale'];

/**
 * The last check on every JavaScript event before it is sent. Keeps the user id and nothing else
 * about the person, removes request bodies, headers, cookies and query strings, scrubs messages,
 * exception texts, tags and breadcrumbs, and drops extra data that could carry patient details.
 */
export function beforeSend(event: ErrorEvent): ErrorEvent | null {
    const e: ErrorEvent = { ...event };

    e.user = event.user?.id !== undefined && event.user.id !== null ? { id: String(event.user.id) } : undefined;
    if (!e.user) delete e.user;
    delete e.server_name;

    if (event.request) {
        e.request = { ...(event.request.url ? { url: scrubUrl(event.request.url) } : {}), ...(event.request.method ? { method: event.request.method } : {}) };
    }

    if (event.message) e.message = scrubText(event.message);
    if (event.logentry) {
        e.logentry = event.logentry.message ? { message: scrubText(event.logentry.message) } : undefined;
        if (!e.logentry) delete e.logentry;
    }

    if (event.exception?.values) {
        e.exception = {
            ...event.exception,
            values: event.exception.values.map((ex) => ({
                ...ex,
                ...(ex.value ? { value: scrubText(ex.value) } : {}),
                ...(ex.stacktrace?.frames
                    ? { stacktrace: { ...ex.stacktrace, frames: ex.stacktrace.frames.map(({ vars: _vars, ...frame }) => frame) } }
                    : {}),
            })),
        };
    }

    if (event.breadcrumbs) {
        e.breadcrumbs = event.breadcrumbs.map(beforeBreadcrumb).filter((b): b is Breadcrumb => b !== null);
    }

    if (event.tags) {
        const tags: Record<string, string | number | boolean> = {};
        for (const [k, v] of Object.entries(event.tags)) {
            if (v === null || v === undefined) continue;
            tags[k] = typeof v === 'string' ? scrubText(v) : (v as number | boolean);
        }
        e.tags = tags;
    }

    if (event.extra) {
        const extra = scrubData(event.extra) as Record<string, unknown>;
        if (extra && Object.keys(extra).length) e.extra = extra;
        else delete e.extra;
    }

    if (event.contexts) {
        const contexts: NonNullable<ErrorEvent['contexts']> = {};
        for (const [k, v] of Object.entries(event.contexts)) {
            if (!KEPT_CONTEXTS.has(k) || !v) continue;
            const copy = { ...(v as Record<string, unknown>) };
            if (k === 'device') for (const field of DEVICE_DROP) delete copy[field];
            contexts[k] = copy;
        }
        e.contexts = contexts;
    }

    return e;
}

// ── Setup ────────────────────────────────────────────────

let enabled = false;
const reportedOnce = new Set<string>();

function buildProfile(): string {
    const extra = Constants.expoConfig?.extra as { buildProfile?: unknown } | undefined;
    if (typeof extra?.buildProfile === 'string' && extra.buildProfile) return extra.buildProfile;
    // An over-the-air update's config is read when the update is published, without the build's
    // profile; the channel is named after the profile in eas.json.
    return Updates.channel || 'unknown';
}

export function readEnv(): ReportEnv {
    return {
        dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
        dev: typeof __DEV__ !== 'undefined' && __DEV__,
        test: process.env.NODE_ENV === 'test' || !!process.env.VITEST,
        buildProfile: buildProfile(),
    };
}

/** Sends only from release builds that were given a DSN; never from development builds or tests. */
export function shouldReport(env: ReportEnv): boolean {
    return !!env.dsn && !env.dev && !env.test && env.buildProfile !== 'development';
}

/** The tags on every event: app version, platform, build profile and over-the-air update. */
export function appTags(env: ReportEnv): Record<string, string> {
    return {
        app_version: appVersion() ?? 'unknown',
        platform: Platform.OS,
        build_profile: env.buildProfile,
        update_id: Updates.updateId ?? 'embedded',
        update_channel: Updates.channel ?? 'none',
        runtime_version: Updates.runtimeVersion ?? 'unknown',
    };
}

/** Call once at startup, before anything renders. Returns whether reports will be sent. */
export function initReporting(env: ReportEnv = readEnv()): boolean {
    if (enabled || !shouldReport(env)) return enabled;
    Sentry.init({
        dsn: env.dsn,
        environment: env.buildProfile,
        sendDefaultPii: false,
        // Screens show patient data, so no screenshots, view trees, replays or failed-request bodies.
        attachScreenshot: false,
        attachViewHierarchy: false,
        reportAccessibilityIdentifier: false,
        enableCaptureFailedRequests: false,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        // Errors only: no performance tracing (spans would carry request URLs and timings).
        tracesSampleRate: 0,
        enableAutoSessionTracking: true,
        beforeSend,
        beforeBreadcrumb,
        initialScope: { tags: appTags(env) },
    });
    enabled = true;
    return true;
}

export const isReporting = () => enabled;

// ── Reporting ────────────────────────────────────────────

export interface ReportUser {
    id: string;
    /** Never sent: only used to redact these from free text. */
    name?: string | null;
    mobile?: string | null;
    email?: string | null;
}

/** The whole name, each part of it, the phone number with and without +91, and the email. */
function personalStrings(user: ReportUser): string[] {
    const out = new Set<string>();
    const name = user.name?.trim();
    if (name) {
        out.add(name);
        for (const part of name.split(/\s+/)) if (part.length >= 3) out.add(part);
    }
    const digits = user.mobile?.replace(/\D/g, '') ?? '';
    if (digits.length >= 6) {
        out.add(digits);
        if (digits.length > 10) out.add(digits.slice(-10));
    }
    if (user.email?.trim()) out.add(user.email.trim());
    // Longest first, so "Asha Verma" goes before "Asha".
    return [...out].sort((a, b) => b.length - a.length);
}

/**
 * The signed-in account: Sentry gets its id only. Pass null when no one is signed in: the next
 * account on this phone must not inherit the last one's reports.
 */
export function setReportUser(user: ReportUser | null): void {
    knownPersonal = user ? personalStrings(user) : [];
    if (!enabled) return;
    Sentry.setUser(user ? { id: user.id } : null);
}

interface AxiosLike {
    isAxiosError?: boolean;
    message?: string;
    stack?: string;
    code?: string;
    config?: { method?: string; url?: string; baseURL?: string };
    response?: { status?: number };
}

/** Method, path and status of a failed API call, without its body, headers or query string. */
export function describeApiError(error: unknown): { message: string; tags: Record<string, string> } | null {
    const e = error as AxiosLike | null;
    if (!e || typeof e !== 'object' || e.isAxiosError !== true) return null;
    const method = (e.config?.method ?? 'get').toUpperCase();
    const path = scrubUrl(e.config?.url ?? '');
    const status = e.response?.status;
    return {
        message: `${method} ${path} failed: ${status ? `HTTP ${status}` : e.code || 'no response'}`,
        tags: { http_method: method, http_path: path, http_status: status ? String(status) : 'none' },
    };
}

/**
 * The error as Sentry should see it. An axios error carries its request (Authorization header,
 * body) and response (patient data); only its method, path, status and stack are kept.
 */
export function toReportable(error: unknown): { error: Error; tags: Record<string, string> } {
    const api = describeApiError(error);
    if (api) {
        const clean = new Error(api.message);
        clean.name = 'ApiError';
        const stack = (error as AxiosLike).stack;
        if (stack) clean.stack = `ApiError: ${api.message}\n${stack.split('\n').slice(1).join('\n')}`;
        return { error: clean, tags: api.tags };
    }
    if (error instanceof Error) {
        const clean = new Error(scrubText(error.message));
        clean.name = error.name;
        if (error.stack) clean.stack = `${error.name}: ${clean.message}\n${error.stack.split('\n').slice(1).join('\n')}`;
        return { error: clean, tags: {} };
    }
    return { error: new Error(typeof error === 'string' ? scrubText(error) : 'Non-error thrown'), tags: {} };
}

function cleanTags(tags: ReportContext['tags']): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(tags ?? {})) {
        if (v === null || v === undefined) continue;
        out[k] = scrubText(String(v)).slice(0, 200);
    }
    return out;
}

function claimOnce(key: string | undefined): boolean {
    if (!key) return true;
    if (reportedOnce.has(key)) return false;
    reportedOnce.add(key);
    return true;
}

/** Reports an error the app handled (or a boundary caught). Never throws. */
export function reportError(error: unknown, ctx: ReportContext): void {
    if (!enabled || !claimOnce(ctx.once)) return;
    try {
        const { error: clean, tags } = toReportable(error);
        Sentry.withScope((scope) => {
            scope.setLevel(ctx.level ?? 'error');
            scope.setTags({ area: ctx.area, ...tags, ...cleanTags(ctx.tags) });
            if (ctx.componentStack) scope.setContext('react', { componentStack: ctx.componentStack });
            Sentry.captureException(clean);
        });
    } catch {
        // Reporting must never break the screen it reports on.
    }
}

/** Reports an outcome that is not an exception (push registration came back 'unavailable'). */
export function reportIssue(message: string, ctx: ReportContext): void {
    if (!enabled || !claimOnce(ctx.once)) return;
    try {
        Sentry.withScope((scope) => {
            scope.setLevel(ctx.level ?? 'warning');
            scope.setTags({ area: ctx.area, ...cleanTags(ctx.tags) });
            Sentry.captureMessage(scrubText(message));
        });
    } catch {
        // Never breaks the caller.
    }
}

/** Test hook: forgets the started state and the once-per-run keys. */
export function resetReportingForTests(): void {
    enabled = false;
    knownPersonal = [];
    reportedOnce.clear();
}
