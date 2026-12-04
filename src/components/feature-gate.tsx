import { router } from 'expo-router';
import type { ComponentType, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { LoadingBlock } from '@/components/consult/states';
import { Colors, Radius, Space, Type, Fonts } from '@/constants/theme';
import { useFeatures, type FeatureKey } from '@/lib/features';

/**
 * Where a link, push or old bookmark into a feature that is off for this person lands (consult
 * before launch). Never an error loop: the screen behind it is not mounted, so it calls nothing.
 */
export function NotAvailable({ onRetry }: { onRetry?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { paddingTop: insets.top + Space[6] }]} testID="feature-not-available">
      <Text style={styles.title} accessibilityRole="header">Not available yet</Text>
      <Text style={styles.body}>This part of DocNow is not open yet. Lab tests, reports and your orders are on Home.</Text>
      <Pressable
        style={styles.cta}
        onPress={() => router.replace('/')}
        accessibilityRole="button"
        accessibilityLabel="Go to Home"
        testID="feature-go-home">
        <Text style={styles.ctaText}>Go to Home</Text>
      </Pressable>
      {onRetry ? (
        <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel="Check again" testID="feature-retry">
          <Text style={styles.link}>Check again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Shows `children` only when one of `features` is on for this person. Until the first answer
 * (no cached one either) it waits, so a tester's deep link is not turned away while flags load.
 */
export function FeatureGate({ features, children }: { features: FeatureKey | FeatureKey[]; children: ReactNode }) {
  const flags = useFeatures();
  const keys = Array.isArray(features) ? features : [features];
  if (keys.some((k) => flags[k])) return <>{children}</>;
  if (!flags.ready) return <LoadingBlock variant="screen" label="Loading" />;
  return <NotAvailable onRetry={flags.failed ? flags.refetch : undefined} />;
}

/**
 * For a Stack's `screenLayout`: every screen is gated while the navigator itself stays mounted, so
 * a cold-start deep link keeps its nested route and history while the flags load.
 */
export function gateScreens(features: FeatureKey | FeatureKey[]) {
  function GatedScreenLayout({ children }: { children: ReactNode }) {
    return <FeatureGate features={features}>{children}</FeatureGate>;
  }
  return GatedScreenLayout;
}

/** A route screen behind a flag: `export default gated('consult', HealthScreen)`. */
export function gated<P extends object>(features: FeatureKey | FeatureKey[], Screen: ComponentType<P>) {
  function GatedScreen(props: P) {
    return (
      <FeatureGate features={features}>
        <Screen {...props} />
      </FeatureGate>
    );
  }
  GatedScreen.displayName = `Gated(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return GatedScreen;
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', gap: Space[3], padding: Space[6], backgroundColor: Colors.background },
  title: { ...Type.bodyStrong, fontSize: 20, color: Colors.ink, textAlign: 'center' },
  body: { ...Type.body, color: Colors.inkMuted, textAlign: 'center' },
  cta: { marginTop: Space[2], backgroundColor: Colors.primary, borderRadius: Radius.md, paddingVertical: 12, paddingHorizontal: Space[6] },
  ctaText: { color: Colors.primaryForeground, fontFamily: Fonts.bold },
  link: { ...Type.small, color: Colors.primary, fontFamily: Fonts.bold, paddingVertical: Space[2] },
});
