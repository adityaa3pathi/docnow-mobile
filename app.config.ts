import type { ConfigContext, ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest, type ConfigPlugin } from 'expo/config-plugins';

const LOCATION_PERMISSION = 'DocNow uses your location to fill in your address for sample collection.';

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

/** The EAS project id (expo.dev). `eas init` writes it to app.json as extra.eas.projectId. */
function easProjectId(config: ConfigContext['config']): string | undefined {
    const id = (config.extra as { eas?: { projectId?: unknown } } | undefined)?.eas?.projectId;
    return typeof id === 'string' && id ? id : undefined;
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
    return withReleaseManifest(baseConfig(config, release), { release });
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
                    },
                },
            ],
        ],
    };
}
