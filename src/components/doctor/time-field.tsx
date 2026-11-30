import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';
import { isoToIstLocal, istLocalToIso } from '@/lib/consult/availability';
import { localToPicker, pickerToLocal, pickerToTime, timeToPicker } from '@/lib/consult/pickerTime';
import { formatIstDateTime, formatIstDay, serverNow } from '@/lib/consult/time';

interface Props {
  label: string;
  /** "HH:mm" in time mode, "YYYY-MM-DDTHH:mm" in datetime mode, "YYYY-MM-DD" in date mode. Always Indian time. */
  value: string;
  mode: 'time' | 'datetime' | 'date';
  onChange: (value: string) => void;
  /** Date mode: what an empty value reads (default "Any date"). */
  emptyText?: string;
}

function shown(value: string, mode: Props['mode']) {
  if (!value) return 'Choose';
  if (mode === 'time') return value;
  if (mode === 'date') {
    const iso = istLocalToIso(`${value}T12:00`);
    return iso ? formatIstDay(iso) : 'Choose';
  }
  const iso = istLocalToIso(value);
  return iso ? formatIstDateTime(iso) : 'Choose';
}

// The picker reports phone-zone fields; we treat them as Indian time (see pickerTime.ts).
function startValue(value: string, mode: Props['mode']): Date {
  if (mode === 'time') return timeToPicker(value);
  if (mode === 'date') return localToPicker(`${value || isoToIstLocal(new Date(serverNow()).toISOString()).slice(0, 10)}T12:00`) ?? new Date();
  return localToPicker(value) ?? localToPicker(isoToIstLocal(new Date().toISOString())) ?? new Date();
}

export function TimeField({ label, value, mode, onChange, emptyText }: Props) {
  if (mode === 'date') return <DateField label={label} value={value} onChange={onChange} emptyText={emptyText} />;
  return <TimeOrDateTimeField label={label} value={value} mode={mode} onChange={onChange} />;
}

/**
 * A day that may be left empty (a search filter). Empty reads "Any date" on both platforms, unlike the
 * iOS compact picker, which always shows a day; Done takes the shown day even when it is today; ✕ clears.
 */
function DateField({ label, value, onChange, emptyText = 'Any date' }: Omit<Props, 'mode'>) {
  const [draft, setDraft] = useState<Date | null>(null);
  const text = value ? shown(value, 'date') : emptyText;
  const pickedDay = (d: Date) => pickerToLocal(d).slice(0, 10);
  const open = () => {
    const start = startValue(value, 'date');
    if (Platform.OS === 'ios') {
      setDraft(start);
      return;
    }
    DateTimePickerAndroid.open({ value: start, mode: 'date', onChange: (e, d) => e.type === 'set' && d && onChange(pickedDay(d)) });
  };
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.dateRow}>
        <Pressable
          style={[styles.button, styles.flex]}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${text}. Tap to change`}>
          <Text style={[styles.value, !value && styles.placeholder]}>{text}</Text>
        </Pressable>
        {value ? (
          <Pressable onPress={() => onChange('')} style={styles.clear} accessibilityRole="button" accessibilityLabel={`Clear ${label}`}>
            <Text style={styles.clearText}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      {Platform.OS === 'ios' && draft ? (
        <Modal transparent animationType="slide" onRequestClose={() => setDraft(null)}>
          <View style={styles.sheetBackdrop}>
            <View style={styles.sheet}>
              <DateTimePicker value={draft} mode="date" display="inline" onChange={(_e, d) => d && setDraft(d)} accessibilityLabel={label} />
              <View style={styles.sheetButtons}>
                <Pressable onPress={() => setDraft(null)} style={styles.sheetBtn} accessibilityRole="button" accessibilityLabel="Cancel">
                  <Text style={styles.sheetBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    onChange(pickedDay(draft));
                    setDraft(null);
                  }}
                  style={styles.sheetBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Done">
                  <Text style={[styles.sheetBtnText, styles.sheetDone]}>Done</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

function TimeOrDateTimeField({ label, value, mode, onChange }: Omit<Props, 'mode'> & { mode: 'time' | 'datetime' }) {
  const current = startValue(value, mode);
  const accept = (e: DateTimePickerEvent, d?: Date) => {
    if (e.type === 'set' && d) onChange(mode === 'time' ? pickerToTime(d) : pickerToLocal(d));
  };

  const openAndroid = () => {
    if (mode === 'time') {
      DateTimePickerAndroid.open({ value: current, mode: 'time', is24Hour: true, onChange: accept });
      return;
    }
    DateTimePickerAndroid.open({
      value: current,
      mode: 'date',
      onChange: (e, date) => {
        if (e.type !== 'set' || !date) return;
        DateTimePickerAndroid.open({
          value: date,
          mode: 'time',
          is24Hour: false,
          onChange: (e2, time) => {
            if (e2.type !== 'set' || !time) return;
            const merged = new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.getHours(), time.getMinutes());
            onChange(pickerToLocal(merged));
          },
        });
      },
    });
  };

  if (Platform.OS === 'ios') {
    return (
      <View style={styles.wrap}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.iosRow}>
          <DateTimePicker value={current} mode={mode} display="compact" onChange={accept} accessibilityLabel={label} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        style={styles.button}
        onPress={openAndroid}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown(value, mode)}. Tap to change`}>
        <Text style={styles.value}>{shown(value, mode)}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4, flexGrow: 1, flexShrink: 1, minWidth: 110 },
  label: { fontWeight: '600', color: Colors.foreground, fontSize: 13 },
  button: { backgroundColor: '#f3f3f5', borderRadius: Radius.xl, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48, justifyContent: 'center' },
  value: { fontSize: 16, color: Colors.foreground },
  iosRow: { alignItems: 'flex-start', minHeight: 48, justifyContent: 'center' },
  flex: { flex: 1 },
  placeholder: { color: Colors.mutedForeground },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontSize: 16, color: Colors.mutedForeground },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  sheet: { backgroundColor: Colors.card, borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl, padding: 16, paddingBottom: 32 },
  sheetButtons: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  sheetBtn: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  sheetBtnText: { fontSize: 16, color: Colors.primary },
  sheetDone: { fontWeight: '700' },
});
