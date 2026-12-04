import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { CircleCheck, CircleHelp, TriangleAlert } from 'lucide-react-native';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { allergyState } from '@/lib/health';

interface Props {
  allergies?: string[];
  allergiesConfirmedAt?: string | null;
  /** `overlay` sits on top of the video: compact, and a long list scrolls instead of covering the call. */
  variant?: 'overlay' | 'inline';
}

/**
 * The patient's allergies where the doctor is looking: over the video and in the prescription
 * pad. A listed allergy is bright red; "never asked" is amber, never shown as "none".
 */
export function AllergyAlert({ allergies, allergiesConfirmedAt, variant = 'inline' }: Props) {
  const state = allergyState({ allergies, allergiesConfirmedAt });
  const overlay = variant === 'overlay';
  if (state === 'listed') {
    const text = `Allergies: ${allergies!.join(', ')}`;
    return (
      <View style={[styles.box, styles.listed, overlay && styles.shadow]} accessibilityRole="alert" accessibilityLabel={text} testID="allergy-alert">
        <View style={styles.row}>
          <TriangleAlert size={overlay ? 16 : 18} color="#ffffff" />
          <ScrollView style={[styles.flex, overlay && styles.overlayScroll]} nestedScrollEnabled>
            <Text style={[styles.listedText, overlay && styles.small]}>
              <Text style={styles.listedHead}>ALLERGIES: </Text>
              {allergies!.join(', ')}
            </Text>
          </ScrollView>
        </View>
      </View>
    );
  }
  if (state === 'unknown') {
    return (
      <View style={[styles.box, styles.unknown, overlay && styles.shadow]} accessibilityLabel="Allergies not confirmed" testID="allergy-alert">
        <View style={styles.row}>
          <CircleHelp size={16} color={Colors.warningInk} />
          <Text style={[styles.unknownText, styles.flex]}>Allergies not confirmed. Ask the patient before prescribing.</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.box, overlay ? styles.noneOverlay : styles.none]} testID="allergy-alert">
      <View style={styles.row}>
        <CircleCheck size={16} color={overlay ? '#ffffff' : Colors.successInk} />
        <Text style={[styles.noneText, overlay && styles.noneTextOverlay]}>No known allergies (told by the patient)</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flexShrink: 1 },
  box: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.lg },
  shadow: { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  listed: { backgroundColor: '#DC2626' },
  overlayScroll: { maxHeight: 64 },
  listedText: { ...Type.body, color: '#ffffff', fontFamily: Type.bodyStrong.fontFamily },
  small: { fontSize: 14, lineHeight: 20 },
  listedHead: { fontFamily: Fonts.bold, letterSpacing: 0.5 },
  unknown: { backgroundColor: Colors.amberTint },
  unknownText: { ...Type.small, color: Colors.warningInk, fontFamily: Type.bodyStrong.fontFamily },
  none: { backgroundColor: Colors.successSoft },
  noneOverlay: { backgroundColor: 'rgba(0, 0, 0, 0.6)', alignSelf: 'flex-start' },
  noneText: { ...Type.small, color: Colors.successInk },
  noneTextOverlay: { color: '#ffffff' },
});
