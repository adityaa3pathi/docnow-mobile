import { StyleSheet, Text, TextInput, View } from 'react-native';

import { X } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Type } from '@/constants/theme';
import { addTags } from '@/lib/health';

interface Props {
  label: string;
  hint?: string;
  values: string[];
  onChange: (values: string[]) => void;
  /** What is typed in the box and not added yet; the form adds it on save. */
  draft: string;
  onDraftChange: (draft: string) => void;
  placeholder?: string;
  suggestions?: readonly string[];
  /** Allergies show in red. */
  tone?: 'normal' | 'warn';
  disabled?: boolean;
  testID?: string;
}

/** A list of short entries (allergies, conditions, medicines): type and Add, tap a suggestion, tap an entry to remove it. */
export function TagField({ label, hint, values, onChange, draft, onDraftChange, placeholder, suggestions = [], tone = 'normal', disabled, testID }: Props) {
  const warn = tone === 'warn';
  const add = () => {
    const next = addTags(values, draft);
    onChange(next.list);
    if (!next.error) onDraftChange('');
  };
  const open = suggestions.filter((s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()));

  return (
    <View style={[styles.field, disabled && styles.off]}>
      <Text style={styles.label}>{label}</Text>
      {values.length ? (
        <View style={styles.chips}>
          {values.map((v) => (
            <Pressable
              key={v}
              onPress={() => !disabled && onChange(values.filter((x) => x !== v))}
              style={[styles.chip, warn ? styles.chipWarn : styles.chipOn]}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${v}`}>
              <Text style={[styles.chipText, warn ? styles.chipTextWarn : styles.chipTextOn]}>{v}</Text>
              <X size={14} color={warn ? Colors.dangerInk : Colors.primary} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.row}>
        <TextInput
          style={[styles.input, styles.flex]}
          value={draft}
          onChangeText={onDraftChange}
          onSubmitEditing={add}
          placeholder={placeholder}
          placeholderTextColor={Colors.inkSubtle}
          editable={!disabled}
          returnKeyType="done"
          maxLength={200}
          accessibilityLabel={label}
          accessibilityHint={hint}
          testID={testID}
        />
        <Pressable
          onPress={add}
          disabled={disabled || !draft.trim()}
          style={[styles.addBtn, (disabled || !draft.trim()) && styles.off]}
          accessibilityRole="button"
          accessibilityLabel={`Add to ${label}`}>
          <Text style={styles.addText}>Add</Text>
        </Pressable>
      </View>
      {!disabled && open.length ? (
        <View style={styles.chips}>
          {open.map((s) => (
            <Pressable
              key={s}
              onPress={() => onChange(addTags(values, s).list)}
              style={styles.chip}
              accessibilityRole="button"
              accessibilityLabel={`Add ${s}`}>
              <Text style={styles.chipText}>+ {s}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  flex: { flex: 1 },
  off: { opacity: 0.5 },
  label: { ...Type.bodyStrong, color: Colors.ink },
  hint: { ...Type.small, color: Colors.inkMuted },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { ...Type.body, minHeight: 44, borderWidth: 1, borderColor: Colors.borderStrong, borderRadius: Radius.md, paddingHorizontal: 12, color: Colors.ink, backgroundColor: Colors.surface },
  addBtn: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: Radius.md, backgroundColor: Colors.primarySoft },
  addText: { ...Type.bodyStrong, color: Colors.primary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipOn: { backgroundColor: Colors.primarySoft, borderColor: Colors.primary },
  chipWarn: { backgroundColor: Colors.dangerSoft, borderColor: Colors.danger },
  chipText: { ...Type.small, color: Colors.ink },
  chipTextOn: { color: Colors.primary },
  chipTextWarn: { color: Colors.dangerInk, fontFamily: Type.bodyStrong.fontFamily },
});
