import * as Sentry from '@sentry/react-native';
import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Monitoring = typeof import('./monitoring');

/** Each test gets a fresh module, so "started" never leaks between them. */
async function load(dsn?: string): Promise<Monitoring> {
  vi.resetModules();
  if (dsn === undefined) vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', '');
  else vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', dsn);
  return import('./monitoring');
}

function axiosError(status?: number) {
  const config = {
    method: 'post',
    url: '/api/consult/bookings/0b9a4f8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/verify?phone=9876543210',
    headers: new AxiosHeaders({ Authorization: 'Bearer secret-token' }),
    data: JSON.stringify({ razorpay_signature: 'sig', notes: 'chest pain' }),
  };
  const response = status
    ? { status, statusText: '', headers: {}, config, data: { message: 'Patient Asha Verma not found' } }
    : undefined;
  return new AxiosError('Request failed', status ? 'ERR_BAD_RESPONSE' : 'ECONNABORTED', config, null, response);
}

beforeEach(() => {
  vi.mocked(Sentry.init).mockClear();
  vi.mocked(Sentry.captureException).mockClear();
  vi.mocked(Sentry.captureMessage).mockClear();
  vi.mocked(Sentry.setUser).mockClear();
  vi.mocked(Sentry.setTags).mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('without a DSN', () => {
  it('starts nothing and sends nothing', async () => {
    const m = await load();
    m.initMonitoring();
    m.setMonitoringUser('user-1');
    m.reportError(new Error('boom'), 'test');
    m.reportIssue('odd', 'test');
    expect(Sentry.init).not.toHaveBeenCalled();
    expect(Sentry.setUser).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });
});

describe('with a DSN', () => {
  it('starts once with privacy options and tags the version and platform', async () => {
    const m = await load('https://key@o1.ingest.sentry.io/1');
    m.initMonitoring();
    m.initMonitoring();
    expect(Sentry.init).toHaveBeenCalledTimes(1);
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: 'https://key@o1.ingest.sentry.io/1',
        environment: 'development',
        sendDefaultPii: false,
        attachScreenshot: false,
        attachViewHierarchy: false,
        enableCaptureFailedRequests: false,
      }),
    );
    expect(Sentry.setTags).toHaveBeenCalledWith({ app_version: '1.2.0', platform: 'web' });
  });

  it('identifies the account by id only, and forgets it on sign-out', async () => {
    const m = await load('https://key@o1.ingest.sentry.io/1');
    m.initMonitoring();
    m.setMonitoringUser('user-1');
    m.setMonitoringUser(null);
    expect(vi.mocked(Sentry.setUser).mock.calls).toEqual([[{ id: 'user-1' }], [null]]);
  });

  it('reports an API error as method, path and status, with no body, headers or ids', async () => {
    const m = await load('https://key@o1.ingest.sentry.io/1');
    m.initMonitoring();
    m.reportError(axiosError(502), 'payment-verify', { flow: 'consult' });

    const [sent, hint] = vi.mocked(Sentry.captureException).mock.calls[0];
    expect(sent).toBeInstanceOf(Error);
    expect(sent).not.toBeInstanceOf(AxiosError);
    expect((sent as Error).name).toBe('ApiError');
    expect((sent as Error).message).toBe('POST /api/consult/bookings/:id/verify failed with 502');
    expect(hint).toEqual({ tags: { where: 'payment-verify' }, extra: { flow: 'consult' } });
    const text = JSON.stringify({ ...(sent as object), message: (sent as Error).message, hint });
    for (const secret of ['secret-token', 'sig', 'chest pain', 'Asha', '9876543210']) expect(text).not.toContain(secret);
  });

  it('names network failures that never got a response', async () => {
    const m = await load('https://key@o1.ingest.sentry.io/1');
    m.initMonitoring();
    m.reportError(axiosError(), 'push-registration');
    expect((vi.mocked(Sentry.captureException).mock.calls[0][0] as Error).message).toBe(
      'POST /api/consult/bookings/:id/verify failed: ECONNABORTED',
    );
  });

  it('reports non-exception problems as warnings', async () => {
    const m = await load('https://key@o1.ingest.sentry.io/1');
    m.initMonitoring();
    m.reportIssue('Push token rejected', 'push-registration', { reason: 'denied' });
    expect(Sentry.captureMessage).toHaveBeenCalledWith('Push token rejected', {
      level: 'warning',
      tags: { where: 'push-registration' },
      extra: { reason: 'denied' },
    });
  });
});

describe('scrubbing', () => {
  it('keeps only the user id and strips request data from every event', async () => {
    const m = await load();
    const event = m.scrubEvent({
      type: undefined,
      user: { id: 'user-1', email: 'a@b.c', ip_address: '1.2.3.4', username: 'Asha' },
      request: {
        url: 'https://api.docnow.in/api/profile?phone=9876543210',
        data: '{"name":"Asha"}',
        headers: { Authorization: 'Bearer x' },
        cookies: { sid: 'x' },
        query_string: 'phone=9876543210',
      },
    });
    expect(event.user).toEqual({ id: 'user-1' });
    expect(event.request).toEqual({ url: '/api/profile' });
  });

  it('drops console breadcrumbs and reduces HTTP ones to method, status and path', async () => {
    const m = await load();
    expect(m.scrubBreadcrumb({ category: 'console', message: 'patient Asha' })).toBeNull();
    expect(
      m.scrubBreadcrumb({
        category: 'xhr',
        data: { method: 'GET', status_code: 200, url: 'https://api.docnow.in/api/lab/reports/12345678?x=1', request_body_size: 10 },
      }),
    ).toEqual({ category: 'xhr', data: { method: 'GET', status_code: 200, url: '/api/lab/reports/:n' } });
    const nav = { category: 'navigation', data: { from: '/', to: '/consult/my' } };
    expect(m.scrubBreadcrumb(nav)).toBe(nav);
  });

  it('reduces URLs to safe paths', async () => {
    const m = await load();
    expect(m.safePath(undefined)).toBe('');
    expect(m.safePath('/api/x?token=abc#frag')).toBe('/api/x');
    expect(m.safePath('https://docnow.in/call/0b9a4f8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b')).toBe('/call/:id');
  });
});
