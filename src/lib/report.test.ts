/** Crash reporting: nothing personal, no tokens and no request or response bodies ever leave the phone. */
import * as Sentry from '@sentry/react-native';
import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    beforeBreadcrumb,
    beforeSend,
    initReporting,
    readEnv,
    reportError,
    reportIssue,
    resetReportingForTests,
    scrubText,
    scrubUrl,
    setReportUser,
    shouldReport,
    type ReportEnv,
} from './report';

type ErrorEvent = Parameters<typeof beforeSend>[0];

const RELEASE: ReportEnv = { dsn: 'https://key@o1.ingest.sentry.io/2', dev: false, test: false, buildProfile: 'production' };

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTQyIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
const PII = ['Asha Verma', '9876543210', '+91 98765 43210', 'asha@example.com', JWT, 'diabetes', 'Metformin', 'otp=123456', 'rzp_sig_abc'];

function leaks(value: unknown): string[] {
    const text = JSON.stringify(value);
    return PII.filter((p) => text.includes(p));
}

beforeEach(() => {
    vi.mocked(Sentry.init).mockClear();
    vi.mocked(Sentry.setUser).mockClear();
    vi.mocked(Sentry.captureException).mockClear();
    vi.mocked(Sentry.captureMessage).mockClear();
});
afterEach(() => resetReportingForTests());

describe('when reports are sent', () => {
    it('never from tests (this run included)', () => {
        expect(readEnv().test).toBe(true);
        expect(shouldReport(readEnv())).toBe(false);
        expect(initReporting()).toBe(false);
        expect(Sentry.init).not.toHaveBeenCalled();
    });

    it('never without a DSN, from a development build or the development profile', () => {
        expect(shouldReport({ ...RELEASE, dsn: undefined })).toBe(false);
        expect(shouldReport({ ...RELEASE, dsn: '' })).toBe(false);
        expect(shouldReport({ ...RELEASE, dev: true })).toBe(false);
        expect(shouldReport({ ...RELEASE, buildProfile: 'development' })).toBe(false);
        expect(shouldReport(RELEASE)).toBe(true);
        expect(shouldReport({ ...RELEASE, buildProfile: 'preview' })).toBe(true);
    });

    it('a build without a DSN runs normally and every report call does nothing', () => {
        expect(initReporting({ ...RELEASE, dsn: undefined })).toBe(false);
        expect(() => {
            reportError(new Error('x'), { area: 'app' });
            reportIssue('x', { area: 'push' });
            setReportUser({ id: 'user-1' });
        }).not.toThrow();
        expect(Sentry.init).not.toHaveBeenCalled();
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(Sentry.captureMessage).not.toHaveBeenCalled();
        expect(Sentry.setUser).not.toHaveBeenCalled();
    });

    it('starts with no default PII, no screenshots or view trees, the scrubbers and the build tags', () => {
        expect(initReporting(RELEASE)).toBe(true);
        const options = vi.mocked(Sentry.init).mock.calls[0][0]!;
        expect(options).toMatchObject({
            dsn: RELEASE.dsn,
            environment: 'production',
            sendDefaultPii: false,
            attachScreenshot: false,
            attachViewHierarchy: false,
            enableCaptureFailedRequests: false,
            beforeSend,
            beforeBreadcrumb,
        });
        expect((options.initialScope as { tags: Record<string, string> }).tags).toEqual({
            app_version: '1.2.0',
            platform: 'web',
            build_profile: 'production',
            update_id: 'embedded',
            update_channel: 'none',
            runtime_version: 'unknown',
        });
    });
});

describe('beforeSend', () => {
    const event = (): ErrorEvent => ({
        type: undefined,
        message: `Failed for Asha Verma asha@example.com 9876543210 Bearer ${JWT}`,
        user: { id: 'user-42', email: 'asha@example.com', username: 'Asha Verma', ip_address: '1.2.3.4', name: 'Asha Verma', phone: '9876543210' } as ErrorEvent['user'],
        request: {
            url: 'https://api.docnow.in/api/consult/bookings/bk_123?phone=9876543210&otp=123456',
            method: 'POST',
            data: { patientName: 'Asha Verma', diagnosis: 'diabetes' },
            query_string: 'phone=9876543210',
            cookies: { session: JWT },
            headers: { Authorization: `Bearer ${JWT}` },
        },
        exception: {
            values: [
                {
                    type: 'TypeError',
                    value: `Cannot read medicines of Asha Verma at https://api.docnow.in/api/x?token=${JWT}`,
                    stacktrace: { frames: [{ filename: 'app:///index.bundle', vars: { patient: 'Asha Verma', phone: '9876543210' } }] },
                },
            ],
        },
        breadcrumbs: [
            { category: 'console', message: 'patient {"name":"Asha Verma","allergies":"diabetes"}' },
            {
                category: 'xhr',
                type: 'http',
                data: {
                    method: 'post',
                    url: 'https://api.docnow.in/api/payments/verify?razorpay_signature=rzp_sig_abc',
                    status_code: 500,
                    request_body: '{"razorpay_signature":"rzp_sig_abc"}',
                    response_body: '{"name":"Asha Verma"}',
                    request_body_size: 120,
                },
            },
            { category: 'touch', message: 'Touch event within element: Call Asha Verma', data: { path: [{ name: 'Pressable', label: 'Call Asha Verma' }] } },
            { category: 'navigation', data: { from: '/call/abcdefghijklmnopqrstuvwxyz0123', to: '/consult/booking/bk_99?phone=9876543210' } },
        ],
        extra: {
            booking: { patientName: 'Asha Verma', medicines: ['Metformin'] },
            phone: '9876543210',
            attempt: 2,
            note: `token=${JWT}`,
        },
        tags: { area: 'payment', who: 'asha@example.com' },
        contexts: {
            device: { model: 'Pixel 8', name: "Asha Verma's Pixel", timezone: 'Asia/Kolkata' },
            os: { name: 'Android', version: '15' },
            patient: { name: 'Asha Verma', diagnosis: 'diabetes' },
        },
    });

    it('lets no name, phone number, email, token, body or health data through', () => {
        setReportUser({ id: 'user-42', name: 'Asha Verma', mobile: '+91 98765 43210', email: 'asha@example.com' });
        const out = beforeSend(event())!;
        expect(leaks(out)).toEqual([]);
    });

    it('identifies the user by id only', () => {
        expect(beforeSend(event())!.user).toEqual({ id: 'user-42' });
        const anonymous = beforeSend({ ...event(), user: { email: 'asha@example.com' } })!;
        expect(anonymous.user).toBeUndefined();
    });

    it('keeps only the method and a path without ids or query string from the request', () => {
        expect(beforeSend(event())!.request).toEqual({ url: 'https://api.docnow.in/api/consult/bookings/:id', method: 'POST' });
    });

    it('drops console breadcrumbs and keeps method, path and status of network calls', () => {
        const crumbs = beforeSend(event())!.breadcrumbs!;
        expect(crumbs.find((c) => c.category === 'console')).toBeUndefined();
        expect(crumbs.find((c) => c.category === 'xhr')!.data).toEqual({ method: 'POST', url: 'https://api.docnow.in/api/payments/verify', status_code: 500 });
        expect(crumbs.find((c) => c.category === 'touch')).toEqual({ category: 'touch', level: undefined, timestamp: undefined, type: undefined });
        expect(crumbs.find((c) => c.category === 'navigation')!.data).toEqual({ from: '/call/:id', to: '/consult/booking/:id' });
    });

    it('drops stack frame variables, custom contexts and the device name', () => {
        const out = beforeSend(event())!;
        expect(out.exception!.values![0].stacktrace!.frames![0]).toEqual({ filename: 'app:///index.bundle' });
        expect(out.contexts).toEqual({ device: { model: 'Pixel 8' }, os: { name: 'Android', version: '15' } });
    });

    it('keeps harmless extra values and scrubs tags', () => {
        const out = beforeSend(event())!;
        expect(out.extra).toEqual({ attempt: 2 });
        expect(out.tags).toEqual({ area: 'payment', who: '[redacted]' });
    });
});

describe('beforeBreadcrumb', () => {
    it('strips bodies, sizes and query strings from fetch breadcrumbs', () => {
        const out = beforeBreadcrumb({
            category: 'fetch',
            data: { method: 'GET', url: '/api/profile?email=asha@example.com', status_code: 200, response_body_size: 900, body: 'Asha Verma' },
        });
        expect(out!.data).toEqual({ method: 'GET', url: '/api/profile', status_code: 200 });
    });

    it('drops console output', () => {
        expect(beforeBreadcrumb({ category: 'console', message: 'Asha Verma' })).toBeNull();
    });
});

describe('scrubbing helpers', () => {
    it('scrubUrl removes query strings, fragments, credentials and id-like segments', () => {
        expect(scrubUrl('https://user:pw@api.docnow.in/api/lab/bookings/12345/report?sig=abc#top')).toBe('https://api.docnow.in/api/lab/bookings/:id/report');
        expect(scrubUrl('/api/consult/guest/AbCdEfGhIjKlMnOpQrStUv/join')).toBe('/api/consult/guest/:id/join');
        expect(scrubUrl('/api/doctors')).toBe('/api/doctors');
    });

    it('scrubText removes emails, phone numbers, JWTs and bearer tokens', () => {
        const out = scrubText(`asha@example.com +91 98765 43210 ${JWT} Bearer abc.def password=hunter2`);
        expect(leaks(out)).toEqual([]);
        expect(out).not.toContain('hunter2');
        expect(out).not.toContain('abc.def');
    });
});

describe('reportError', () => {
    beforeEach(() => initReporting(RELEASE));

    it('sends an axios error as method, path and status only: no headers, token or bodies', () => {
        const error = new AxiosError(
            'Request failed with status code 500',
            'ERR_BAD_RESPONSE',
            { method: 'post', url: '/api/payments/verify?id=1', headers: new AxiosHeaders({ Authorization: `Bearer ${JWT}` }), data: '{"razorpay_signature":"rzp_sig_abc"}' },
            null,
            { status: 500, statusText: 'x', headers: {}, config: { headers: new AxiosHeaders() }, data: { name: 'Asha Verma', diagnosis: 'diabetes' } },
        );
        reportError(error, { area: 'payment', tags: { stage: 'verify' } });
        const sent = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
        expect(sent).not.toBe(error);
        expect(sent.name).toBe('ApiError');
        expect(sent.message).toBe('POST /api/payments/verify failed: HTTP 500');
        expect(sent).not.toHaveProperty('config');
        expect(sent).not.toHaveProperty('request');
        expect(sent).not.toHaveProperty('response');
        expect(leaks({ message: sent.message, stack: sent.stack })).toEqual([]);
    });

    it('tags the area and scrubs caller tags', () => {
        const scope = { setLevel: vi.fn(), setTags: vi.fn(), setContext: vi.fn() };
        vi.mocked(Sentry.withScope).mockImplementationOnce(((fn: (s: typeof scope) => void) => fn(scope)) as never);
        reportError(new Error('boom'), { area: 'call', tags: { stage: 'connect', who: 'asha@example.com' } });
        expect(scope.setTags).toHaveBeenCalledWith({ area: 'call', stage: 'connect', who: '[redacted]' });
        expect(scope.setLevel).toHaveBeenCalledWith('error');
    });

    it('reports a once-keyed problem only once per run', () => {
        reportIssue('Push registration unavailable', { area: 'push', once: 'k' });
        reportIssue('Push registration unavailable', { area: 'push', once: 'k' });
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    });

    it('never throws, even when the SDK does', () => {
        vi.mocked(Sentry.captureException).mockImplementationOnce(() => {
            throw new Error('sdk down');
        });
        expect(() => reportError(new Error('x'), { area: 'app' })).not.toThrow();
    });
});

describe('setReportUser', () => {
    it('sets the id only, and clears it on sign-out', () => {
        initReporting(RELEASE);
        setReportUser({ id: 'user-42', name: 'Asha Verma', mobile: '9876543210', email: 'asha@example.com' });
        expect(Sentry.setUser).toHaveBeenLastCalledWith({ id: 'user-42' });
        setReportUser(null);
        expect(Sentry.setUser).toHaveBeenLastCalledWith(null);
    });

    it("redacts the signed-in person's own details from free text, and forgets them on sign-out", () => {
        setReportUser({ id: 'user-42', name: 'Asha Verma', mobile: '+91-9876543210', email: 'asha@example.com' });
        expect(scrubText('No slot for Asha Verma (verma) on 9876543210')).toBe('No slot for [redacted] ([redacted]) on [redacted]');
        setReportUser(null);
        expect(scrubText('Dr. Verma joined')).toBe('Dr. Verma joined');
    });
});
