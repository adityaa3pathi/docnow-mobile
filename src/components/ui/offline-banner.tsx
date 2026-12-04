import { onlineManager } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react-native';
import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Motion } from '@/constants/motion';
import { Colors, Fonts, Radius } from '@/constants/theme';

/** Online as React Query sees it (NetInfo, wired in lib/query-client). Unknown counts as online. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(onlineManager.subscribe.bind(onlineManager), () => onlineManager.isOnline());
}

/**
 * A small pill under the status bar while the phone has no connection, so screens showing saved
 * data or a failed refresh are not mistaken for the app being broken. It never takes taps.
 */
export function OfflineBanner() {
  const online = useIsOnline();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <Animated.View
      entering={Motion.bannerIn}
      exiting={Motion.bannerOut}
      style={[styles.wrap, { top: insets.top + 4 }]}
      pointerEvents="none"
      testID="offline-banner">
      <View style={styles.pill} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <WifiOff size={14} color={Colors.onPrimary} />
        <Text style={styles.text}>You are offline. Showing saved information.</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 999, elevation: 999 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.ink,
  },
  text: { fontFamily: Fonts.medium, fontSize: 12, lineHeight: 16, color: Colors.onPrimary },
});
