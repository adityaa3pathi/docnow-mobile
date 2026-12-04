import { StyleSheet, Text, View } from 'react-native';

import { Check } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Space, Type } from '@/constants/theme';
import { formatPaise } from '@/lib/consult/format';
import type { ConsultPrice } from '@/lib/consult/price';

interface Props {
  balancePaise: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The price with the current choice, for the line under the title. */
  price: ConsultPrice;
  disabled?: boolean;
}

/** "Use DocNow wallet" on Review and pay. Shown only when the wallet has money in it. */
export function WalletToggle({ balancePaise, checked, onChange, price, disabled }: Props) {
  const detail = checked
    ? price.payPaise === 0
      ? price.discountPaise > 0 ? 'Your wallet covers the rest.' : 'Your wallet covers the whole fee.'
      : `${formatPaise(price.walletPaise)} from your wallet, the rest by card or UPI.`
    : 'Pay part or all of the fee from it.';
  const balance = `Balance ${formatPaise(balancePaise)}.`;
  return (
    <Pressable
      testID="wallet-toggle"
      style={[styles.wrap, checked && styles.wrapOn, disabled && styles.off]}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !!disabled }}
      aria-checked={checked}
      accessibilityLabel={`Use DocNow wallet. ${balance} ${detail}`}>
      <View style={[styles.box, checked && styles.boxOn]}>{checked ? <Check size={16} color={Colors.onPrimary} strokeWidth={3} /> : null}</View>
      <View style={styles.text}>
        <Text style={styles.title}>Use DocNow wallet</Text>
        <Text style={styles.muted}>
          {balance} {detail}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    gap: Space[3],
    alignItems: 'flex-start',
    minHeight: 44,
    padding: Space[4],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  wrapOn: { borderColor: Colors.primary, backgroundColor: Colors.primarySoft },
  off: { opacity: 0.5 },
  box: {
    width: 24,
    height: 24,
    marginTop: 2,
    borderRadius: Radius.sm,
    borderWidth: 2,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  text: { flex: 1, gap: 2 },
  title: { ...Type.bodyStrong, color: Colors.ink },
  muted: { ...Type.small, color: Colors.inkMuted },
});
