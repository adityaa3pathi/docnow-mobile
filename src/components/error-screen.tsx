import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Type } from '@/constants/theme';
import { reportError } from '@/lib/monitoring';

/** What a screen tells the person when it crashes. Wording per area, so a payment screen can reassure about money. */
export const ERROR_TEXT = {
  root: 'DocNow ran into a problem. Your account and bookings are safe.',
  call: 'The call screen ran into a problem. Tap Retry to rejoin the call.',
  checkout: 'This screen ran into a problem. If you already paid, your payment is not lost: check your bookings before paying again.',
  screen: 'This screen ran into a problem. Your account and bookings are safe.',
} as const;

export type ErrorArea = keyof typeof ERROR_TEXT;

/**
 * The screen a route's ErrorBoundary export shows instead of closing the app. It reports the error
 * once, and Retry re-renders the route.
 */
export function ErrorScreen({ error, retry, area }: ErrorBoundaryProps & { area: ErrorArea }) {
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    reportError(error, `error-boundary:${area}`);
  }, [error, area]);

  // A crash on the first render would otherwise leave the splash screen covering this one.
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  const onRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <View style={styles.screen} accessibilityRole="alert">
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.body}>{ERROR_TEXT[area]}</Text>
      <Pressable
        onPress={onRetry}
        disabled={retrying}
        style={({ pressed }) => [styles.retry, (pressed || retrying) && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Retry"
        testID="error-retry"
        accessibilityState={{ disabled: retrying, busy: retrying }}>
        <Text style={styles.retryText}>Retry</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32, backgroundColor: Colors.surface },
  title: { ...Type.titleLg, color: Colors.ink, textAlign: 'center' },
  body: { ...Type.body, color: Colors.inkMuted, textAlign: 'center', maxWidth: 360 },
  retry: { marginTop: 8, minHeight: 48, minWidth: 160, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, borderRadius: Radius.md, backgroundColor: Colors.primary },
  pressed: { opacity: 0.8 },
  retryText: { ...Type.bodyStrong, color: Colors.onPrimary },
});
