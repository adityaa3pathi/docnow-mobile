import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Type } from '@/constants/theme';

/** One choice out of a few (radio chips). RN-web needs aria-checked; accessibilityState alone is not rendered. */
export function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T | ''; onChange: (v: T) => void }) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <Pressable
            key={v}
            onPress={() => onChange(v)}
            style={[styles.chip, on && styles.chipOn]}
            accessibilityRole="radio"
            accessibilityLabel={text}
            accessibilityState={{ checked: on }}
            aria-checked={on}>
            <Text style={[styles.text, on && styles.textOn]} numberOfLines={1}>{text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Any number of choices (symptoms). */
export function ToggleChips<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <View style={styles.row} accessibilityLabel={label}>
      {options.map(([v, text]) => {
        const on = value.includes(v);
        return (
          <Pressable
            key={v}
            onPress={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}
            style={[styles.chip, on && styles.chipSoft]}
            accessibilityRole="checkbox"
            accessibilityLabel={text}
            accessibilityState={{ checked: on }}
            aria-checked={on}>
            <Text style={[styles.text, on && styles.textSoft]}>{text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { maxWidth: '100%', minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipOn: { borderColor: Colors.primary, backgroundColor: Colors.primary },
  chipSoft: { borderColor: Colors.primary, backgroundColor: Colors.primarySoft },
  text: { ...Type.bodyStrong, color: Colors.ink },
  textOn: { color: Colors.onPrimary },
  textSoft: { color: Colors.primary },
});
