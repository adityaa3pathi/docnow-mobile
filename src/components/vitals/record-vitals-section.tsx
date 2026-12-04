import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { FLOW_LABEL, SYMPTOM_LABEL, formatDay, formatReadingTime, readingDetail, readingValue, type RecordVitals, type VitalReading } from '@/lib/vitals';
import { VitalsChart } from './vitals-chart';

/**
 * Read-only vitals in a doctor's shared record (ported from the web's RecordVitalsSection): the latest
 * reading of each kind, the trend, and the period logs with the patient's estimate. Numbers only.
 */
function Readings({ title, readings, total, kind }: { title: string; readings: VitalReading[]; total?: number; kind: 'BP' | 'SUGAR' }) {
  const [open, setOpen] = useState(false);
  if (!readings.length) return null;
  // Newest first, whatever order the server sent.
  const sorted = [...readings].sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
  const latest = sorted[0]!;
  const detail = readingDetail(latest);
  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      <Text style={styles.body}>
        Latest <Text style={styles.strong}>{readingValue(latest)}</Text>
        <Text style={styles.muted}> · {formatReadingTime(latest.measuredAt)}{detail ? ` · ${detail}` : ''}</Text>
      </Text>
      {total !== undefined && total > readings.length ? (
        <Text style={styles.note}>Showing the latest {readings.length} of {total} readings in this period; the chart covers only these.</Text>
      ) : null}
      {readings.length > 1 ? <VitalsChart readings={readings} kind={kind} height={150} /> : null}
      <Pressable
        onPress={() => setOpen((x) => !x)}
        hitSlop={8}
        style={styles.toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${open ? 'Hide' : 'Show'} ${readings.length === 1 ? 'the reading' : `all ${readings.length} ${title.toLowerCase()} readings`}`}>
        <Text style={styles.link}>
          {open ? 'Hide' : readings.length === 1 ? 'Show the reading' : `All ${readings.length} readings`} {open ? '▲' : '▼'}
        </Text>
      </Pressable>
      {open ? (
        <View style={styles.list}>
          {sorted.map((r, i) => {
            const d = readingDetail(r);
            return (
              <View key={r.id} style={[styles.row, i > 0 && styles.rowLine]}>
                <Text style={styles.strongText}>{readingValue(r)}</Text>
                <Text style={styles.muted}>{formatReadingTime(r.measuredAt)}{d ? ` · ${d}` : ''}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function RecordVitalsSection({ vitals }: { vitals: RecordVitals | null | undefined }) {
  if (!vitals) return null;
  const empty = !vitals.bp.length && !vitals.sugar.length && !vitals.periods.length;
  return (
    <View style={styles.wrap} testID="record-vitals">
      <Text style={styles.muted}>Typed in by the patient (not measured by DocNow). Readings since {formatDay(vitals.since)}.</Text>
      {empty ? <Text style={styles.muted}>No vitals logged.</Text> : null}
      <Readings title="Blood pressure" readings={vitals.bp} total={vitals.totals?.bp} kind="BP" />
      <Readings title="Blood sugar" readings={vitals.sugar} total={vitals.totals?.sugar} kind="SUGAR" />
      {vitals.periods.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">Periods</Text>
          {vitals.totals && vitals.totals.periods > vitals.periods.length ? (
            <Text style={styles.note}>The latest {vitals.periods.length} of {vitals.totals.periods} logged periods.</Text>
          ) : null}
          {vitals.periodEstimate ? (
            <Text style={styles.muted}>
              Average cycle {vitals.periodEstimate.averageCycleDays} days (last {vitals.periodEstimate.cyclesUsed} cycles). Patient&apos;s estimated next
              start: {formatDay(vitals.periodEstimate.nextStart)}.
            </Text>
          ) : null}
          <View style={styles.list}>
            {vitals.periods.map((p, i) => {
              const extra = [p.flow ? FLOW_LABEL[p.flow] : '', p.symptoms.map((s) => SYMPTOM_LABEL[s] ?? s).join(', ')].filter(Boolean).join(' · ');
              return (
                <View key={p.id} style={[styles.row, i > 0 && styles.rowLine]}>
                  <Text style={styles.strongText}>{formatDay(p.startDate)}{p.endDate ? ` – ${formatDay(p.endDate)}` : ' (ongoing)'}</Text>
                  {extra ? <Text style={styles.muted}>{extra}</Text> : null}
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  section: { gap: 8 },
  heading: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.ink },
  strong: { fontFamily: Fonts.bold, color: Colors.ink },
  strongText: { ...Type.bodyStrong, color: Colors.ink },
  muted: { ...Type.caption, color: Colors.inkMuted },
  note: { ...Type.caption, color: Colors.ink },
  link: { ...Type.bodyStrong, color: Colors.primary },
  toggle: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  list: { borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md },
  row: { paddingHorizontal: 12, paddingVertical: 6, gap: 2 },
  rowLine: { borderTopWidth: 1, borderTopColor: Colors.border },
});
