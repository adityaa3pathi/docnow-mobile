import type { ConfigContext, ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest, withMainApplication, type ConfigPlugin } from 'expo/config-plugins';

const LOCATION_PERMISSION = 'DocNow uses your location to fill in your address for sample collection.';

/** Environment variables as the config reads them. */
type Env = Record<string, string | undefined>;

/** EAS profiles that talk to a real server (staging or production) and so may use HTTPS only. */
const RELEASE_PROFILES = ['preview', 'production'];

/** True for an EAS preview or production build. Local and development builds may call a backend over plain HTTP. */
export function isReleaseBuild(profile = process.env.EAS_BUILD_PROFILE): boolean {
    return RELEASE_PROFILES.includes(profile ?? '');
}

/**
 * Android permissions that library defaults add but the app never uses. Play Console asks about
 * them and the store page lists them. The photo picker needs no storage permission (it uses the
 * system picker), and nothing draws over other apps.
 */
export const BLOCKED_ANDROID_PERMISSIONS = [
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.READ_EXTERNAL_STORAGE',
];

const WRITE_STORAGE = 'android.permission.WRITE_EXTERNAL_STORAGE';
/** Android 9. Below Android 10 expo-image-picker needs WRITE_EXTERNAL_STORAGE to take a photo with the camera. */
const LAST_SDK_NEEDING_WRITE_STORAGE = '28';

/**
 * Keeps WRITE_EXTERNAL_STORAGE only up to Android 9, where the camera needs it, and on release
 * builds turns plain-HTTP traffic off (debug builds get their own manifest that allows it).
 */
export function releaseManifest(
    manifest: AndroidConfig.Manifest.AndroidManifest,
    release: boolean,
): AndroidConfig.Manifest.AndroidManifest {
    const out = AndroidConfig.Manifest.ensureToolsAvailable(manifest);
    const permissions = (out.manifest['uses-permission'] ??= []);
    let write = permissions.find((p) => p.$['android:name'] === WRITE_STORAGE);
    if (!write) {
        write = { $: { 'android:name': WRITE_STORAGE } };
        permissions.push(write);
    }
    Object.assign(write.$, {
        'android:maxSdkVersion': LAST_SDK_NEEDING_WRITE_STORAGE,
        // Libraries declare it up to Android 12; the app's own value wins the manifest merge.
        'tools:replace': 'android:maxSdkVersion',
    });
    if (release) {
        AndroidConfig.Manifest.getMainApplicationOrThrow(out).$['android:usesCleartextTraffic'] = 'false';
    }
    return out;
}

const withReleaseManifest: ConfigPlugin<{ release: boolean }> = (config, { release }) =>
    withAndroidManifest(config, (mod) => {
        mod.modResults = releaseManifest(mod.modResults, release);
        return mod;
    });

/**
 * HTTP keep-alive for the app's network client (axios / fetch go through React Native's OkHttp).
 * On Jio (IPv6 + NAT64) an idle HTTP/2 connection is silently dropped by the carrier, and OkHttp kept
 * reusing it: after ~2 minutes idle every request hung until the 15 s timeout. HTTP/2 pings find a
 * dead connection (and keep a live one's NAT mapping warm), and a short pool keep-alive retires idle
 * connections before the carrier does. Built from React Native's own builder, so cookies and the
 * HTTP cache stay as they were.
 */
export const OKHTTP = { pingSeconds: 20, keepAliveSeconds: 60, maxIdle: 5 } as const;
const FACTORY_CLASS = 'DocNowOkHttpFactory';

const IMPORTS = [
    'com.facebook.react.modules.network.OkHttpClientFactory',
    'com.facebook.react.modules.network.OkHttpClientProvider',
    'java.util.concurrent.TimeUnit',
    'okhttp3.ConnectionPool',
    'okhttp3.OkHttpClient',
];

/** The factory class, appended to MainApplication.kt (Kotlin allows several classes in one file). */
export function okHttpFactorySource(): string {
    return `
/** Written by app.config.ts (OKHTTP). HTTP/2 pings + a short keep-alive so a carrier-dropped connection is never reused. */
class ${FACTORY_CLASS}(private val context: android.content.Context) : OkHttpClientFactory {
  override fun createNewNetworkModuleClient(): OkHttpClient =
    OkHttpClientProvider.createClientBuilder(context)
      .pingInterval(${OKHTTP.pingSeconds}, TimeUnit.SECONDS)
      .connectionPool(ConnectionPool(${OKHTTP.maxIdle}, ${OKHTTP.keepAliveSeconds}, TimeUnit.SECONDS))
      .retryOnConnectionFailure(true)
      .build()
}
`;
}

const INSTALL = `OkHttpClientProvider.setOkHttpClientFactory(${FACTORY_CLASS}(applicationContext))`;

/** Adds the factory to MainApplication.kt and installs it in onCreate before React Native starts (once). */
export function withOkHttpFactoryInstalled(mainApplication: string): string {
    if (mainApplication.includes(INSTALL)) return mainApplication;
    if (!/\n\s*loadReactNative\(this\)/.test(mainApplication)) {
        throw new Error('MainApplication.kt has no loadReactNative(this): cannot install the OkHttp keep-alive factory');
    }
    const missing = IMPORTS.filter((name) => !mainApplication.includes(`import ${name}\n`));
    const imports = missing.map((name) => `import ${name}\n`).join('');
    return (
        mainApplication
            .replace(/\nimport /, `\n${imports}import `)
            .replace(/\n(\s*)loadReactNative\(this\)/, `\n$1${INSTALL}\n$1loadReactNative(this)`)
            .trimEnd() +
        '\n' +
        okHttpFactorySource()
    );
}

const withOkHttpKeepAlive: ConfigPlugin = (config) =>
    withMainApplication(config, (mod) => {
        if (mod.modResults.language !== 'kt') throw new Error('The OkHttp keep-alive plugin expects a Kotlin MainApplication');
        mod.modResults.contents = withOkHttpFactoryInstalled(mod.modResults.contents);
        return mod;
    });

/** The EAS project id (expo.dev). `eas init` writes it to app.json as extra.eas.projectId. */
function easProjectId(config: ConfigContext['config']): string | undefined {
    const id = (config.extra as { eas?: { projectId?: unknown } } | undefined)?.eas?.projectId;
    return typeof id === 'string' && id ? id : undefined;
}

/**
 * Firebase's google-services.json, which Android push needs (Expo sends through FCM). It is kept
 * out of git: EAS hands the build a path through the GOOGLE_SERVICES_JSON file variable.
 */
export function googleServicesFile(config: ConfigContext['config'], env: Env = process.env): string | undefined {
    return env.GOOGLE_SERVICES_JSON || config.android?.googleServicesFile || undefined;
}

/**
 * Stops an EAS preview or production Android build that has no Firebase file. Without it push
 * registration fails on every phone, and nothing would say so until call alerts never arrive.
 * Local runs, development builds, iOS builds and `eas update` are not affected.
 */
export function assertPushConfig(config: ConfigContext['config'], env: Env = process.env): void {
    const onEasAndroidBuild = env.EAS_BUILD === 'true' && env.EAS_BUILD_PLATFORM === 'android';
    if (onEasAndroidBuild && isReleaseBuild(env.EAS_BUILD_PROFILE) && !googleServicesFile(config, env)) {
        throw new Error(
            'GOOGLE_SERVICES_JSON is not set for this EAS environment, so Android push would not work. ' +
                'Upload google-services.json as an EAS file variable (see README, "Push notifications").',
        );
    }
}

/**
 * Sentry's source map upload runs inside EAS builds when SENTRY_AUTH_TOKEN (an EAS secret, never in
 * git) is set; without it the build skips the upload instead of failing. SENTRY_ORG and
 * SENTRY_PROJECT are plain EAS environment variables.
 */
const sentryPlugin: [string, Record<string, unknown>] = [
    '@sentry/react-native/expo',
    {
        url: process.env.SENTRY_URL ?? 'https://sentry.io/',
        ...(process.env.SENTRY_ORG ? { organization: process.env.SENTRY_ORG } : {}),
        ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
        disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
    },
];

export default ({ config }: ConfigContext): ExpoConfig => {
    const release = isReleaseBuild();
    assertPushConfig(config);
    return withOkHttpKeepAlive(withReleaseManifest(baseConfig(config, release), { release }));
};

function baseConfig(config: ConfigContext['config'], release: boolean): ExpoConfig {
    return {
        ...config,
        extra: {
            ...config.extra,
            // Tags crash reports. Set by EAS during a build; an over-the-air update has none and the
            // app falls back to its channel, which is named after the profile in eas.json.
            ...(process.env.EAS_BUILD_PROFILE ? { buildProfile: process.env.EAS_BUILD_PROFILE } : {}),
        },
        name: config.name ?? 'DocNow',
        slug: config.slug ?? 'docnow-mobile',
        // Over-the-air updates come from EAS Update for this project. Without the project id the build
        // has no update URL and simply runs the JavaScript it shipped with.
        updates: {
            ...config.updates,
            ...(easProjectId(config) ? { url: `https://u.expo.dev/${easProjectId(config)}` } : {}),
        },
        ios: {
            ...config.ios,
            infoPlist: {
                ...config.ios?.infoPlist,
                // Staging and production are HTTPS. Only local and development builds may call a plain-HTTP backend.
                ...(release ? { NSAppTransportSecurity: { NSAllowsArbitraryLoads: false } } : {}),
            },
        },
        android: {
            ...config.android,
            googleServicesFile: googleServicesFile(config),
            blockedPermissions: [...new Set([...(config.android?.blockedPermissions ?? []), ...BLOCKED_ANDROID_PERMISSIONS])],
            config: {
                ...config.android?.config,
                googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY },
            },
        },
        // iOS uses Apple Maps through react-native-maps, so it needs no key.
        plugins: [
            ...(config.plugins ?? []),
            sentryPlugin,
            ['expo-location', { locationWhenInUsePermission: LOCATION_PERMISSION }],
            [
                'expo-build-properties',
                {
                    android: {
                        // LiveKit's WebRTC references a JNI class it does not ship; without this R8 fails the release build.
                        extraProguardRules: '-dontwarn livekit.org.jni_zero.JniZeroJni',
                        // Real phones are ARM. The x86/x86_64 copies only serve emulators and made the APK ~198 MB.
                        buildArchs: ['armeabi-v7a', 'arm64-v8a'],
                        // Compress native libraries inside the APK: a much smaller download for testers.
                        useLegacyPackaging: true,
                    },
                },
            ],
        ],
    };
}
