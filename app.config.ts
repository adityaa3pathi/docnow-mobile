import type { ConfigContext, ExpoConfig } from 'expo/config';

const LOCATION_PERMISSION = 'DocNow uses your location to fill in your address for sample collection.';

/**
 * Everything static stays in app.json; this only adds what must come from the environment.
 * The Android Maps key lives in EAS secrets as GOOGLE_MAPS_ANDROID_API_KEY, never in git.
 */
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

export default ({ config }: ConfigContext): ExpoConfig => ({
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
    android: {
        ...config.android,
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
});
