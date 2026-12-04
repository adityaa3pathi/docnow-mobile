import { AlarmClock, Bell, FileText, type LucideIcon, Megaphone, Tag, Video, X } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Animated as NativeAnimated, PanResponder, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import type { InAppToast } from '@/hooks/useNotifications';
import { CHANNEL_IDS, isCampaignChannel } from '@/lib/notifications';
import Animated from 'react-native-reanimated';
import { Motion } from '@/constants/motion';

const ICON: Record<string, LucideIcon> = {
  [CHANNEL_IDS.call]: Video,
  [CHANNEL_IDS.clinical]: FileText,
  [CHANNEL_IDS.reminders]: AlarmClock,
  [CHANNEL_IDS.offers]: Tag,
  [CHANNEL_IDS.updates]: Megaphone,
};

/** How far a flick must travel (up, or to either side) before it dismisses the banner. */
const DISMISS_UP = 30;
const DISMISS_SIDE = 90;

/** Lets the banner follow a finger up or sideways and dismisses it past a threshold; otherwise it springs back. */
function useSwipeAway(onDismiss: () => void, toastId: string | undefined) {
  const [drag] = useState(() => new NativeAnimated.ValueXY());
  // Each new banner starts in place, whichever way the last one was flicked off.
  useEffect(() => drag.setValue({ x: 0, y: 0 }), [drag, toastId]);
  const responder = useMemo(
    () =>
      PanResponder.create({
        // Taps still reach the banner's buttons; only a real drag is taken.
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 || g.dy < -8,
        onPanResponderMove: (_e, g) => drag.setValue({ x: g.dx, y: Math.min(0, g.dy) }),
        onPanResponderRelease: (_e, g) => {
          if (g.dy < -DISMISS_UP || Math.abs(g.dx) > DISMISS_SIDE) {
            const to = Math.abs(g.dx) > DISMISS_SIDE ? { x: Math.sign(g.dx) * 500, y: 0 } : { x: 0, y: -200 };
            NativeAnimated.timing(drag, { toValue: to, duration: 160, useNativeDriver: true }).start(() => onDismiss());
          } else {
            NativeAnimated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () => NativeAnimated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start(),
      }),
    [drag, onDismiss],
  );
  return { handlers: responder.panHandlers, style: { transform: drag.getTranslateTransform() } };
}

interface Props {
  toast: InAppToast | null;
  onOpen: () => void;
  onDismiss: () => void;
}

/** Heads-up banner for notifications that arrive while the app is open. Calls get the loud treatment. */
export function NotificationToast({ toast, onOpen, onDismiss }: Props) {
  const insets = useSafeAreaInsets();
  const swipe = useSwipeAway(onDismiss, toast?.id);
  if (!toast) return null;
  const Icon = (toast.channel && ICON[toast.channel]) || Bell;

  const isCall = toast.channel === CHANNEL_IDS.call;
  const actionable = toast.target !== null;

  return (
    <Animated.View
      key={toast.id}
      entering={Motion.bannerIn}
      exiting={Motion.bannerOut}
      style={[styles.wrap, { top: insets.top + 8 }]}
      pointerEvents="box-none">
      <NativeAnimated.View style={swipe.style} {...swipe.handlers}>
      <Pressable
        style={[styles.card, isCall && styles.callCard]}
        onPress={actionable ? onOpen : onDismiss}
        accessibilityRole={actionable ? 'button' : 'alert'}
        accessibilityLabel={`${toast.title}. ${toast.body}${actionable ? '. Double tap to open' : ''}`}
        accessibilityHint="Swipe up to dismiss"
        // Offers and updates wait for the screen reader to finish; clinical alerts interrupt.
        accessibilityLiveRegion={isCampaignChannel(toast.channel) ? 'polite' : 'assertive'}>
        <View style={[styles.iconTile, isCall && styles.callIconTile]}>
          <Icon size={20} color={isCall ? Colors.onPrimary : Colors.primary} />
        </View>
        <View style={styles.textCol}>
          <Text style={[styles.title, isCall && styles.callText]} numberOfLines={1}>{toast.title}</Text>
          {toast.body ? (
            <Text style={[styles.body, isCall && styles.callSub]} numberOfLines={2}>{toast.body}</Text>
          ) : null}
        </View>
        {actionable ? (
          <View style={[styles.cta, isCall && styles.callCta]}>
            <Text style={[styles.ctaText, isCall && styles.callCtaText]}>{isCall ? 'Join' : 'View'}</Text>
          </View>
        ) : null}
        <Pressable onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Dismiss notification" style={styles.close}>
          <X size={16} color={isCall ? Colors.onPrimary : Colors.mutedForeground} />
        </Pressable>
      </Pressable>
      </NativeAnimated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 1000, elevation: 1000 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: Radius.xl,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.primarySubtle,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  callCard: { backgroundColor: Colors.primary, borderColor: Colors.primaryDark },
  iconTile: { width: 40, height: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryTint },
  callIconTile: { backgroundColor: 'rgba(255, 255, 255, 0.18)' },
  textCol: { flex: 1 },
  title: { fontSize: 14, fontFamily: Fonts.bold, color: Colors.foreground },
  body: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.mutedForeground, marginTop: 2 },
  callText: { color: Colors.primaryForeground },
  callSub: { color: 'rgba(255, 255, 255, 0.8)' },
  cta: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.md, backgroundColor: Colors.primaryTint },
  callCta: { backgroundColor: Colors.success },
  ctaText: { fontSize: 13, fontFamily: Fonts.bold, color: Colors.primary },
  callCtaText: { color: Colors.primaryForeground },
  close: { padding: 2 },
});
