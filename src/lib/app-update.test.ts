import { describe, expect, it } from 'vitest';

import { FALLBACK_STORE_URL, parseAppConfig, updateVerdict, type AppConfig } from '@/lib/app-update';

const config = (over: Partial<AppConfig['minSupportedVersion']> = {}, store: Partial<AppConfig['storeUrl']> = {}): AppConfig => ({
  minSupportedVersion: { ios: null, android: null, ...over },
  storeUrl: { ios: null, android: null, ...store },
});

describe('parseAppConfig', () => {
  it('reads the server’s answer', () => {
    expect(
      parseAppConfig({
        minSupportedVersion: { ios: '1.3.0', android: '1.2.1' },
        storeUrl: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=in.docnow.app' },
      }),
    ).toEqual({
      minSupportedVersion: { ios: '1.3.0', android: '1.2.1' },
      storeUrl: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=in.docnow.app' },
    });
  });

  it('turns anything missing or odd into null', () => {
    expect(parseAppConfig(null)).toEqual(config());
    expect(parseAppConfig('<html>')).toEqual(config());
    expect(parseAppConfig({ minSupportedVersion: { ios: 13, android: '' }, storeUrl: { android: 'javascript:alert(1)', ios: 'http://x' } })).toEqual(config());
  });
});

describe('updateVerdict', () => {
  it('lets the person in with no answer, no minimum or an unknown platform', () => {
    expect(updateVerdict(undefined, 'android', '1.0.0')).toEqual({ required: false });
    expect(updateVerdict(config(), 'android', '1.0.0')).toEqual({ required: false });
    expect(updateVerdict(config({ android: '9.0.0' }), null, '1.0.0')).toEqual({ required: false });
  });

  it('blocks a build below its platform’s minimum', () => {
    expect(updateVerdict(config({ android: '1.3.0' }, { android: 'https://play.example/x' }), 'android', '1.2.0')).toEqual({
      required: true,
      minimum: '1.3.0',
      storeUrl: 'https://play.example/x',
    });
  });

  it('uses each platform’s own minimum', () => {
    const c = config({ ios: '1.3.0', android: '1.1.0' });
    expect(updateVerdict(c, 'ios', '1.2.0').required).toBe(true);
    expect(updateVerdict(c, 'android', '1.2.0').required).toBe(false);
  });

  it('lets in a build at or above the minimum', () => {
    expect(updateVerdict(config({ android: '1.2.0' }), 'android', '1.2.0').required).toBe(false);
    expect(updateVerdict(config({ android: '1.2.0' }), 'android', '1.10.0').required).toBe(false);
  });

  it('lets the person in when this build’s version is unreadable or the minimum is malformed', () => {
    expect(updateVerdict(config({ android: '1.3.0' }), 'android', null).required).toBe(false);
    expect(updateVerdict(config({ android: 'soon' }), 'android', '1.2.0').required).toBe(false);
  });

  it('falls back to the Play listing when the server names no store link', () => {
    expect(updateVerdict(config({ android: '1.3.0' }), 'android', '1.2.0')).toMatchObject({ storeUrl: FALLBACK_STORE_URL.android });
    expect(updateVerdict(config({ ios: '1.3.0' }), 'ios', '1.2.0')).toMatchObject({ storeUrl: null });
  });
});
