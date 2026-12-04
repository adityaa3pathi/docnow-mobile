import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Pressable } from '@/components/ui/pressable';

/** How far below its resting place the sheet starts; it slides up this far while the backdrop fades in. */
const SLIDE_FROM = 320;
const OPEN_MS = 260;

interface Props {
  visible?: boolean;
  /** Android back and a tap on the backdrop. Leave out for a sheet that must be answered. */
  onClose?: () => void;
  /** The sheet's own look (background, radius, padding, max height). */
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: ReactNode;
}

/**
 * A bottom sheet over a dimmed backdrop. The backdrop fades in place while the sheet slides up
 * (a sliding Modal moves the dim layer with it), a tap outside the sheet closes it, and on iOS
 * the sheet rises above the keyboard. On close both fade out together.
 */
export function BottomSheet({ visible = true, onClose, style, testID, children }: Props) {
  const [offset] = useState(() => new Animated.Value(SLIDE_FROM));

  useEffect(() => {
    if (!visible) {
      offset.setValue(SLIDE_FROM);
      return;
    }
    let cancelled = false;
    let anim: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduceMotion) => {
        if (cancelled) return;
        if (reduceMotion) {
          offset.setValue(0);
          return;
        }
        anim = Animated.timing(offset, { toValue: 0, duration: OPEN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        anim.start();
      });
    return () => {
      cancelled = true;
      anim?.stop();
    };
  }, [visible, offset]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose ?? (() => undefined)}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.backdrop}>
          <Pressable
            feedback={false}
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            disabled={!onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            importantForAccessibility={onClose ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={!onClose}
          />
          <Animated.View style={[style, { transform: [{ translateY: offset }] }]} testID={testID} accessibilityViewIsModal>
            {children}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(31,26,43,0.4)' },
});
