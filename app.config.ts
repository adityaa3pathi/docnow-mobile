import type { ConfigContext, ExpoConfig } from 'expo/config';

const LOCATION_PERMISSION = 'DocNow uses your location to fill in your address for sample collection.';

/**
 * Everything static stays in app.json; this only adds what must come from the environment.
 * The Android Maps key lives in EAS secrets as GOOGLE_MAPS_ANDROID_API_KEY, never in git.
 * Sentry: SENTRY_ORG and SENTRY_PROJECT are plain EAS variables, SENTRY_AUTH_TOKEN an EAS secret.
 * Without the token a build skips the source map upload instead of failing.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
    ...config,
    name: config.name ?? 'DocNow',
    slug: config.slug ?? 'docnow-mobile',
    android: {
        ...config.android,
        config: {
            ...config.android?.config,
            googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY },
        },
    },
    extra: {
        ...config.extra,
        // Crash reports are filed under the build profile (development, preview, production).
        buildProfile: process.env.EAS_BUILD_PROFILE ?? 'local',
    },
    // iOS uses Apple Maps through react-native-maps, so it needs no key.
    plugins: [
        ...(config.plugins ?? []),
        ['expo-location', { locationWhenInUsePermission: LOCATION_PERMISSION }],
        [
            '@sentry/react-native/expo',
            {
                organization: process.env.SENTRY_ORG,
                project: process.env.SENTRY_PROJECT,
                disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
            },
        ],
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
