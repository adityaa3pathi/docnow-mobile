// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import appConfig, {
  assertPushConfig,
  BLOCKED_ANDROID_PERMISSIONS,
  googleServicesFile,
  isReleaseBuild,
  OKHTTP,
  okHttpFactorySource,
  releaseManifest,
  withOkHttpFactoryInstalled,
} from '../../app.config';

const base = { name: 'DocNow', slug: 'docnow-mobile', ios: { infoPlist: { LSApplicationQueriesSchemes: ['tez'] } }, android: { package: 'in.docnow.app' } };

function resolve(profile?: string) {
  if (profile === undefined) vi.stubEnv('EAS_BUILD_PROFILE', '');
  else vi.stubEnv('EAS_BUILD_PROFILE', profile);
  return appConfig({ config: base } as never);
}

function manifest(permissions: Record<string, string>[] = []) {
  return {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      'uses-permission': permissions.map(($) => ({ $ })),
      application: [{ $: { 'android:name': '.MainApplication' } }],
    },
  } as never;
}

const WRITE = 'android.permission.WRITE_EXTERNAL_STORAGE';

afterEach(() => vi.unstubAllEnvs());

describe('isReleaseBuild', () => {
  it('is true only for the preview and production profiles', () => {
    expect(isReleaseBuild('preview')).toBe(true);
    expect(isReleaseBuild('production')).toBe(true);
    expect(isReleaseBuild('development')).toBe(false);
    expect(isReleaseBuild('')).toBe(false);
    expect(isReleaseBuild(undefined)).toBe(false);
  });
});

describe('iOS transport security', () => {
  it.each(['preview', 'production'])('%s builds allow HTTPS only', (profile) => {
    const config = resolve(profile);
    expect(config.ios?.infoPlist?.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoads: false });
    // Other Info.plist keys from app.json are kept.
    expect(config.ios?.infoPlist?.LSApplicationQueriesSchemes).toEqual(['tez']);
  });

  it.each(['development', undefined])('a %s build may still reach a plain-HTTP local backend', (profile) => {
    expect(resolve(profile).ios?.infoPlist?.NSAppTransportSecurity).toBeUndefined();
  });
});

describe('Android permissions', () => {
  it('blocks the permissions the app never uses, on every profile', () => {
    for (const profile of ['development', 'preview', 'production']) {
      const blocked = resolve(profile).android?.blockedPermissions ?? [];
      expect(blocked).toEqual(expect.arrayContaining(BLOCKED_ANDROID_PERMISSIONS));
    }
    expect(BLOCKED_ANDROID_PERMISSIONS).toEqual(
      expect.arrayContaining(['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.READ_EXTERNAL_STORAGE']),
    );
  });

  it('never blocks a permission a feature needs', () => {
    for (const needed of ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', WRITE, 'android.permission.POST_NOTIFICATIONS']) {
      expect(BLOCKED_ANDROID_PERMISSIONS).not.toContain(needed);
    }
  });

  it('keeps WRITE_EXTERNAL_STORAGE only up to Android 9, overriding the libraries', () => {
    const out = releaseManifest(manifest([{ 'android:name': WRITE, 'android:maxSdkVersion': '32' }]), false) as never as {
      manifest: { $: Record<string, string>; 'uses-permission': { $: Record<string, string> }[] };
    };
    const write = out.manifest['uses-permission'].filter((p) => p.$['android:name'] === WRITE);
    expect(write).toHaveLength(1);
    expect(write[0].$).toMatchObject({ 'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' });
    expect(out.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
  });

  it('adds the capped WRITE_EXTERNAL_STORAGE when only a library declares it', () => {
    const out = releaseManifest(manifest(), false) as never as { manifest: { 'uses-permission': { $: Record<string, string> }[] } };
    expect(out.manifest['uses-permission']).toEqual([
      { $: { 'android:name': WRITE, 'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' } },
    ]);
  });

  it('turns plain-HTTP traffic off on release builds only', () => {
    const app = (release: boolean) =>
      (releaseManifest(manifest(), release) as never as { manifest: { application: { $: Record<string, string> }[] } }).manifest.application[0].$;
    expect(app(true)['android:usesCleartextTraffic']).toBe('false');
    expect(app(false)['android:usesCleartextTraffic']).toBeUndefined();
  });
});

describe('Android push config', () => {
  const release = { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'production' };

  it('takes google-services.json from the EAS file variable', () => {
    expect(googleServicesFile({}, { GOOGLE_SERVICES_JSON: '/tmp/eas/google-services.json' })).toBe('/tmp/eas/google-services.json');
    expect(googleServicesFile({ android: { googleServicesFile: './google-services.json' } }, {})).toBe('./google-services.json');
    expect(googleServicesFile({}, {})).toBeUndefined();
  });

  it('passes it to the Android config', () => {
    vi.stubEnv('GOOGLE_SERVICES_JSON', '/tmp/eas/google-services.json');
    expect(resolve('production').android?.googleServicesFile).toBe('/tmp/eas/google-services.json');
  });

  it.each(['preview', 'production'])('stops a %s Android build on EAS without the Firebase file', (profile) => {
    expect(() => assertPushConfig({}, { ...release, EAS_BUILD_PROFILE: profile })).toThrow(/GOOGLE_SERVICES_JSON/);
    expect(() => assertPushConfig({}, { ...release, EAS_BUILD_PROFILE: profile, GOOGLE_SERVICES_JSON: '/x.json' })).not.toThrow();
  });

  it('leaves local runs, development and iOS builds and updates alone', () => {
    expect(() => assertPushConfig({}, { ...release, EAS_BUILD_PROFILE: 'development' })).not.toThrow();
    expect(() => assertPushConfig({}, { ...release, EAS_BUILD_PLATFORM: 'ios' })).not.toThrow();
    expect(() => assertPushConfig({}, { EAS_BUILD_PROFILE: 'production' })).not.toThrow();
    expect(() => assertPushConfig({}, {})).not.toThrow();
  });
});

describe('OkHttp keep-alive (Jio dead-connection fix)', () => {
  const mainApplication = [
    'package `in`.docnow.app',
    '',
    'import android.app.Application',
    'import com.facebook.react.ReactApplication',
    '',
    'class MainApplication : Application(), ReactApplication {',
    '  override fun onCreate() {',
    '    super.onCreate()',
    '    loadReactNative(this)',
    '    ApplicationLifecycleDispatcher.onApplicationCreate(this)',
    '  }',
    '}',
  ].join('\n');

  it('writes a factory on React Native\'s own builder with HTTP/2 pings and a short pool keep-alive', () => {
    const src = okHttpFactorySource();
    expect(src).toContain('OkHttpClientProvider.createClientBuilder(context)');
    expect(src).toContain(`.pingInterval(${OKHTTP.pingSeconds}, TimeUnit.SECONDS)`);
    expect(src).toContain(`ConnectionPool(${OKHTTP.maxIdle}, ${OKHTTP.keepAliveSeconds}, TimeUnit.SECONDS)`);
    // Idle connections must retire well before the ~2 minutes after which Jio drops them.
    expect(OKHTTP.keepAliveSeconds).toBeLessThan(120);
  });

  it('installs the factory before React Native starts, once', () => {
    const once = withOkHttpFactoryInstalled(mainApplication);
    expect(once).toContain('import com.facebook.react.modules.network.OkHttpClientProvider\nimport ');
    expect(once.startsWith('package `in`.docnow.app')).toBe(true);
    expect(once).toContain('class DocNowOkHttpFactory(');
    const install = once.indexOf('OkHttpClientProvider.setOkHttpClientFactory(DocNowOkHttpFactory(applicationContext))');
    expect(install).toBeGreaterThan(-1);
    expect(install).toBeLessThan(once.indexOf('loadReactNative(this)'));
    expect(withOkHttpFactoryInstalled(once)).toBe(once);
  });

  it('refuses a MainApplication it does not recognise rather than build without the fix', () => {
    expect(() => withOkHttpFactoryInstalled('class MainApplication {}')).toThrow(/loadReactNative/);
  });

  it('is part of the resolved config', () => {
    const config = resolve('preview') as unknown as { mods?: { android?: Record<string, unknown> } };
    expect(config.mods?.android?.mainApplication).toBeTruthy();
  });
});
