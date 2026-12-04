import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Field } from '@/components/account/ui';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { TimeField } from '@/components/doctor/time-field';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type } from '@/constants/theme';
import { friendlyError } from '@/lib/consult/api';
import {
  LIMITS, MAX_NOTE, RANGE_DAYS, SUGAR_TIMING_LABEL, bpBody, formatReadingTime, istNowInput, readingDetail, readingValue, sugarBody, vitalsApi,
  type RangeDays, type ReadingsPage, type SugarTiming, type VitalKind, type VitalReading,
} from '@/lib/vitals';
import { Chips } from './chips';
import { VitalsChart } from './vitals-chart';

export const readingsKey = (personId: string, kind: VitalKind, days?: RangeDays) =>
  (days ? ['vitals', 'readings', personId, kind, days] : ['vitals', 'readings', personId, kind]) as readonly unknown[];

const RANGE_OPTIONS: [string, string][] = RANGE_DAYS.map((d) => [String(d), d === 365 ? 'Last year' : `Last ${d} days`]);
const num = { keyboardType: 'number-pad' as const, inputMode: 'numeric' as const, autoComplete: 'off' as const, maxLength: 4 };

function ReadingForm({ kind, personId, onSaved, onCancel }: { kind: VitalKind; personId: string; onSaved: () => void; onCancel: () => void }) {
  const [bp, setBp] = useState({ systolic: '', diastolic: '', pulse: '', measuredAt: istNowInput(), note: '' });
  const [sugar, setSugar] = useState({ glucoseMgDl: '', sugarTiming: '' as SugarTiming | '', measuredAt: istNowInput(), note: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    const out = kind === 'BP' ? bpBody(bp) : sugarBody(sugar);
    if (out.error) {
      setError(out.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await vitalsApi.addReading(personId, out.body!);
      onSaved();
    } catch (e) {
      // The server's own reason (e.g. "Readings can go back at most 5 years").
      setError(friendlyError(e, 'The reading could not be saved. Please try again.'));
      setSaving(false);
    }
  }

  const f = kind === 'BP' ? bp : sugar;
  const setWhen = (v: string) => (kind === 'BP' ? setBp({ ...bp, measuredAt: v }) : setSugar({ ...sugar, measuredAt: v }));
  const setNote = (v: string) => (kind === 'BP' ? setBp({ ...bp, note: v }) : setSugar({ ...sugar, note: v }));
  return (
    <View style={styles.form} accessibilityLabel={kind === 'BP' ? 'Add a blood pressure reading' : 'Add a blood sugar reading'}>
      {kind === 'BP' ? (
        <>
          <View style={styles.pair}>
            <View style={styles.flexItem}>
              <Field label="Upper (systolic)" hint="mmHg" {...num} value={bp.systolic} onChangeText={(v) => setBp({ ...bp, systolic: v })} placeholder="120" testID="bp-systolic" />
            </View>
            <View style={styles.flexItem}>
              <Field label="Lower (diastolic)" hint="mmHg" {...num} value={bp.diastolic} onChangeText={(v) => setBp({ ...bp, diastolic: v })} placeholder="80" testID="bp-diastolic" />
            </View>
          </View>
          <Field label="Pulse (optional)" hint="beats a minute" {...num} value={bp.pulse} onChangeText={(v) => setBp({ ...bp, pulse: v })} placeholder="72" testID="bp-pulse" />
        </>
      ) : (
        <>
          <Field
            label="Blood sugar"
            hint={`mg/dL, ${LIMITS.glucoseMgDl.min}–${LIMITS.glucoseMgDl.max}`}
            {...num}
            value={sugar.glucoseMgDl}
            onChangeText={(v) => setSugar({ ...sugar, glucoseMgDl: v })}
            placeholder="100"
            testID="sugar-value"
          />
          <Text style={styles.label}>When was it measured?</Text>
          <Chips label="When was it measured" options={Object.entries(SUGAR_TIMING_LABEL) as [SugarTiming, string][]} value={sugar.sugarTiming} onChange={(v) => setSugar({ ...sugar, sugarTiming: v })} />
        </>
      )}
      <TimeField label="Date and time" mode="datetime" value={f.measuredAt} onChange={setWhen} />
      <Field label="Note (optional)" maxLength={MAX_NOTE} value={f.note} onChangeText={setNote} placeholder="e.g. after a walk" testID="reading-note" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <View style={styles.pair}>
        <View style={styles.flexItem}>
          <ActionButton label="Cancel" variant="soft" disabled={saving} onPress={onCancel} />
        </View>
        <View style={styles.flexItem}>
          <ActionButton label="Save reading" busyLabel="Saving..." busy={saving} onPress={() => void save()} />
        </View>
      </View>
    </View>
  );
}

/** One person's BP or sugar readings: range, add, trend, list and delete. Numbers only, never judged. */
export function ReadingsPanel({ kind, personId, forName }: { kind: VitalKind; personId: string; forName: string }) {
  const queryClient = useQueryClient();
  const [days, setDays] = useState<RangeDays>(90);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: readingsKey(personId, kind, days), queryFn: () => vitalsApi.readings(personId, kind, days) });
  const name = kind === 'BP' ? 'blood pressure' : 'blood sugar';
  // Every range of this person's readings of this kind: an add or a delete changes them all.
  const refresh = () => queryClient.invalidateQueries({ queryKey: readingsKey(personId, kind) });

  function confirmRemove(r: VitalReading) {
    Alert.alert('Delete this reading?', `${readingValue(r)} on ${formatReadingTime(r.measuredAt)} is deleted for good.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setNotice(null);
          vitalsApi
            .removeReading(r.id)
            .then(() => {
              queryClient.setQueryData<ReadingsPage>(readingsKey(personId, kind, days), (cur) =>
                cur ? { ...cur, readings: cur.readings.filter((x) => x.id !== r.id), total: Math.max(0, cur.total - 1) } : cur,
              );
              void refresh();
            })
            .catch((e) => setNotice(friendlyError(e, 'The reading could not be deleted. Please try again.')));
        },
      },
    ]);
  }

  const readings = q.data?.readings;
  return (
    <View style={styles.wrap}>
      <Chips label="Show readings from" options={RANGE_OPTIONS} value={String(days)} onChange={(v) => setDays(Number(v) as RangeDays)} />
      {adding ? (
        <ReadingForm
          kind={kind}
          personId={personId}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void refresh();
          }}
        />
      ) : (
        <ActionButton label={kind === 'BP' ? 'Add blood pressure reading' : 'Add blood sugar reading'} onPress={() => { setNotice(null); setAdding(true); }} />
      )}
      {notice ? <Notice tone="error">{notice}</Notice> : null}
      {q.isLoading ? (
        <LoadingBlock label={`Loading ${name} readings`} />
      ) : !readings ? (
        <ErrorState message={q.error ? friendlyError(q.error) : `We could not load the ${name} readings.`} onRetry={() => void q.refetch()} />
      ) : readings.length === 0 ? (
        <EmptyState title={`No ${name} readings in this period for ${forName}`} body="Add one from your home monitor or a check-up." />
      ) : (
        <>
          {q.isError ? <Notice tone="error">{friendlyError(q.error)} Showing what loaded earlier.</Notice> : null}
          <View style={styles.chartCard}>
            <VitalsChart readings={readings} kind={kind} />
          </View>
          {q.data!.total > readings.length ? <Text style={styles.small}>Showing the latest {readings.length} of {q.data!.total} readings.</Text> : null}
          <View style={styles.list} accessibilityLabel={`${name} readings`}>
            {readings.map((r) => {
              const d = readingDetail(r);
              return (
                <View key={r.id} style={styles.row} testID={`reading-${r.id}`}>
                  <View style={styles.flexItem}>
                    <Text style={styles.value}>{readingValue(r)}</Text>
                    <Text style={styles.small} numberOfLines={2}>{formatReadingTime(r.measuredAt)}{d ? ` · ${d}` : ''}</Text>
                  </View>
                  <Pressable
                    onPress={() => confirmRemove(r)}
                    hitSlop={8}
                    style={styles.remove}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete the reading ${readingValue(r)} of ${formatReadingTime(r.measuredAt)}`}>
                    <Text style={styles.removeText}>Delete</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  flexItem: { flex: 1, minWidth: 0 },
  form: { gap: 12, padding: 14, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  pair: { flexDirection: 'row', gap: 10 },
  label: { ...Type.bodyStrong, color: Colors.ink },
  chartCard: { padding: 12, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  small: { ...Type.caption, color: Colors.inkMuted },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  value: { ...Type.bodyStrong, color: Colors.ink },
  remove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { ...Type.bodyStrong, color: Colors.dangerInk },
});
