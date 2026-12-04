import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Fonts, Space, Type } from '@/constants/theme';
import { resendLabel } from '@/lib/account/auth-forms';

interface Props {
  seconds: number;
  onResend: () => void;
  /** A resend is on its way: the button waits instead of sending again. */
  sending?: boolean;
}

/**
 * "Did not get the OTP?" with the 10-second wait, then a working Resend OTP button.
 * Not a live region: a screen reader would read the countdown out every second.
 */
export function ResendOtp({ seconds, onResend, sending = false }: Props) {
  const waiting = seconds > 0;
  const label = sending ? 'Sending...' : resendLabel(seconds);
  return (
    <View style={styles.wrap}>
      <Text style={styles.ask}>Did not get the OTP?</Text>
      {waiting ? (
        <Text style={styles.waiting} accessibilityLabel="Resend OTP will be available in a few seconds">
          {label}
        </Text>
      ) : (
        <Pressable
          onPress={onResend}
          disabled={sending}
          accessibilityRole="button"
          accessibilityLabel={sending ? 'Sending a new OTP' : label}
          accessibilityState={{ disabled: sending, busy: sending }}
          style={({ pressed }) => [styles.button, (pressed || sending) && styles.dim]}>
          <Text style={styles.buttonText}>{label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Space[2], minHeight: 44 },
  ask: { ...Type.small, color: Colors.inkMuted },
  waiting: { ...Type.small, fontFamily: Fonts.medium, color: Colors.inkMuted },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Space[2] },
  dim: { opacity: 0.6 },
  buttonText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
});
