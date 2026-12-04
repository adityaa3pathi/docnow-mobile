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

export default ({ config }: ConfigContext): ExpoConfig => ({
    ...config,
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
