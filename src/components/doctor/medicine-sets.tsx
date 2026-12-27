/**
 * Saved medicine sets on the prescription pad (client, 2026-12-15: "BP ki multiple medicines ko
 * combine karke likh sake"). Tap a set to add all its medicines; each stays editable for this
 * patient. "Save these as a set" keeps the medicines on the pad under a name; long-press deletes.
 */
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius } from '@/constants/theme';
import { doctor, friendlyError } from '@/lib/consult/api';
import { toMedicine, type PadMedicine } from '@/lib/consult/prescriptionPad';
import type { MedicineSet } from '@/lib/consult/types';

interface Props {
  /** The medicines on the pad now, for "Save these as a set". */
  medicines: PadMedicine[];
  onAdd: (set: MedicineSet) => void;
}

export function MedicineSets({ medicines, onAdd }: Props) {
  const [sets, setSets] = useState<MedicineSet[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    doctor
      .medicineSets()
      .then((r) => alive && setSets(r.sets))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  async function save() {
    if (!medicines.length) return setMessage({ tone: 'error', text: 'Add the medicines first, then save them as a set.' });
    if (!name.trim()) return setMessage({ tone: 'error', text: 'Name the set, e.g. BP.' });
    setBusy(true);
    setMessage(null);
    try {
      const saved = await doctor.saveMedicineSet({ name: name.trim(), medicines: medicines.map(toMedicine) });
      setSets((cur) => [...(cur ?? []), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setMessage({ tone: 'success', text: `Saved "${saved.name}" with ${medicines.length} ${medicines.length === 1 ? 'medicine' : 'medicines'}.` });
      setNaming(false);
      setName('');
    } catch (e) {
      setMessage({ tone: 'error', text: friendlyError(e, 'Could not save the set.') });
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete(set: MedicineSet) {
    Alert.alert(`Delete the set "${set.name}"?`, 'Prescriptions already written are not changed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          doctor
            .deleteMedicineSet(set.id)
            .then(() => setSets((cur) => (cur ?? []).filter((s) => s.id !== set.id)))
            .catch((e) => setMessage({ tone: 'error', text: friendlyError(e, 'Could not delete the set.') }));
        },
      },
    ]);
  }

  return (
    <View style={styles.box} testID="medicine-sets">
      <Text style={styles.title}>SAVED SETS</Text>
      {failed ? (
        <Text style={styles.muted}>Could not load your saved sets.</Text>
      ) : sets === null ? (
        <Text style={styles.muted}>Loading…</Text>
      ) : sets.length === 0 ? (
        <Text style={styles.muted}>No sets yet. Add the medicines you often give together, then save them as a set.</Text>
      ) : (
        <View style={styles.wrap}>
          {sets.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => onAdd(s)}
              onLongPress={() => confirmDelete(s)}
              style={styles.chip}
              accessibilityRole="button"
              accessibilityLabel={`Add set ${s.name}: ${s.medicines.map((m) => [m.name, m.alternative?.name].filter(Boolean).join(' or ')).join(', ')}`}
              accessibilityHint="Long-press to delete the set"
              testID={`medicine-set-${s.name}`}>
              <Text style={styles.chipText}>+ {s.name}</Text>
              <Text style={styles.chipCount}> ({s.medicines.length})</Text>
            </Pressable>
          ))}
        </View>
      )}

      {naming ? (
        <View style={styles.nameRow}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Name, e.g. BP"
            placeholderTextColor={Colors.inkSubtle}
            maxLength={60}
            style={styles.input}
            accessibilityLabel="Set name"
            testID="medicine-set-name"
            autoFocus
          />
          <ActionButton label="Save set" busyLabel="Saving…" busy={busy} onPress={() => void save()} />
          <Pressable onPress={() => { setNaming(false); setMessage(null); }} accessibilityRole="button" accessibilityLabel="Cancel saving the set" hitSlop={8}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={() => { setNaming(true); setMessage(null); }} accessibilityRole="button" accessibilityLabel="Save these medicines as a set" hitSlop={6}>
          <Text style={styles.link}>Save these medicines as a set</Text>
        </Pressable>
      )}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.border, borderRadius: Radius.md, padding: 10, marginBottom: 10 },
  title: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: Colors.mutedForeground },
  muted: { fontSize: 13, color: Colors.mutedForeground },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 12, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.primary, backgroundColor: Colors.primarySubtle },
  chipText: { fontSize: 14, fontWeight: '700', color: Colors.primary },
  chipCount: { fontSize: 13, color: Colors.mutedForeground },
  nameRow: { gap: 8 },
  input: { minHeight: 44, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 12, fontSize: 15, color: Colors.foreground },
  link: { fontSize: 14, fontWeight: '700', color: Colors.primary },
});
