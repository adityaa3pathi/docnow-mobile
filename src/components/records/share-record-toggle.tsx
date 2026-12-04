import { StyleSheet, Text, View } from 'react-native';

import { Check } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Space, Type } from '@/constants/theme';
import { recordShareText } from '@/lib/consult/consent';

interface Props {
  doctorName: string;
  /** The family member's name; left out for the account holder. */
  forName?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/**
 * "Share my health record with the doctor" on Review and pay. Unticked until the patient ticks it
 * (DPDP Act consent needs a clear yes); the wording shown is the version the server stores.
 */
export function ShareRecordToggle({ doctorName, forName, checked, onChange, disabled }: Props) {
  const title = `Share ${forName ? `${forName}'s` : 'my'} health record with the doctor`;
  const wording = recordShareText(doctorName, forName);
  return (
    <Pressable
      testID="share-record-toggle"
      style={[styles.wrap, checked && styles.wrapOn, disabled && styles.off]}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !!disabled }}
      aria-checked={checked}
      accessibilityLabel={`${title}. ${wording}`}>
      <View style={[styles.box, checked && styles.boxOn]}>{checked ? <Check size={16} color={Colors.onPrimary} strokeWidth={3} /> : null}</View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.muted}>{wording}</Text>
        <Text style={styles.hint}>Optional. Without it the doctor sees only the details on this booking. Add old reports in Profile › Medical Records.</Text>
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
  text: { flex: 1, gap: 4 },
  title: { ...Type.bodyStrong, color: Colors.ink },
  muted: { ...Type.small, color: Colors.inkMuted },
  hint: { ...Type.caption, color: Colors.inkMuted },
});
