import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { TimeField } from '@/components/doctor/time-field';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { friendlyError } from '@/lib/consult/api';
import {
  FLOW_LABEL, MAX_PERIOD_DAYS, SYMPTOM_LABEL, calendarMarks, daysBetween, formatDay, formatMonth, istToday, monthGrid, periodDays, periodError, shiftMonth, vitalsApi,
  type PeriodEstimate, type PeriodFlow, type PeriodLog, type PeriodSymptom,
} from '@/lib/vitals';
import { Chips, ToggleChips } from './chips';

export const periodsKey = (personId: string) => ['vitals', 'periods', personId] as const;
const ROSE = '#e11d48';
const ROSE_INK = '#be123c';

function PeriodForm({ personId, editing, onSaved, onCancel }: { personId: string; editing: PeriodLog | null; onSaved: () => void; onCancel: () => void }) {
  const today = istToday();
  const [startDate, setStart] = useState(editing?.startDate ?? today);
  const [endDate, setEnd] = useState(editing?.endDate ?? '');
  const [flow, setFlow] = useState<PeriodFlow | ''>(editing?.flow ?? '');
  const [symptoms, setSymptoms] = useState<PeriodSymptom[]>(editing?.symptoms ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    const problem = periodError(startDate, endDate, today);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    const body = { startDate, endDate: endDate || null, flow: flow || null, symptoms };
    try {
      await (editing ? vitalsApi.editPeriod(editing.id, body) : vitalsApi.addPeriod(personId, body));
      onSaved();
    } catch (e) {
      // The server's own reason, e.g. "This overlaps the period logged from …".
      setError(friendlyError(e, 'The period could not be saved. Please try again.'));
      setSaving(false);
    }
  }

  return (
    <View style={styles.form} accessibilityLabel={editing ? 'Edit period' : 'Log a period'}>
      <TimeField label="Started on" mode="date" value={startDate} onChange={setStart} emptyText="Choose a day" />
      <TimeField label="Ended on (leave empty if still going)" mode="date" value={endDate} onChange={setEnd} emptyText="Still going" />
      <Text style={styles.label}>Flow (optional)</Text>
      <Chips label="Flow" options={Object.entries(FLOW_LABEL) as [PeriodFlow, string][]} value={flow} onChange={(v) => setFlow(v === flow ? '' : v)} />
      <Text style={styles.label}>Symptoms (optional)</Text>
      <ToggleChips label="Symptoms" options={Object.entries(SYMPTOM_LABEL) as [PeriodSymptom, string][]} value={symptoms} onChange={setSymptoms} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <View style={styles.pair}>
        <View style={styles.flexItem}>
          <ActionButton label="Cancel" variant="soft" disabled={saving} onPress={onCancel} />
        </View>
        <View style={styles.flexItem}>
          <ActionButton label={editing ? 'Save changes' : 'Save period'} busyLabel="Saving..." busy={saving} onPress={() => void save()} />
        </View>
      </View>
    </View>
  );
}

function EstimateLine({ estimate }: { estimate: PeriodEstimate | null }) {
  if (!estimate) return <Text style={styles.small}>Log at least three periods to see an estimate of the next one.</Text>;
  return (
    <View style={styles.estimate} testID="period-estimate">
      <Text style={styles.strong}>
        {estimate.passed ? 'Estimated start was ' : 'Next period estimated around '}
        {formatDay(estimate.nextStart)}
      </Text>
      <Text style={styles.small}>
        {estimate.passed ? 'Log your period when it starts. ' : ''}An estimate from your average cycle of {estimate.averageCycleDays} days (last {estimate.cyclesUsed}{' '}
        cycles), not a medical prediction.
      </Text>
    </View>
  );
}

const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function PeriodCalendar({ logs, estimate, today }: { logs: PeriodLog[]; estimate: PeriodEstimate | null; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const marks = calendarMarks(logs, estimate, today);
  const title = formatMonth(month);
  return (
    <View style={styles.card}>
      <View style={styles.calHead}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={8} style={styles.calNav} accessibilityRole="button" accessibilityLabel="Previous month">
          <Text style={styles.calNavText}>‹</Text>
        </Pressable>
        <Text style={styles.strong} accessibilityLiveRegion="polite">{title}</Text>
        <Pressable onPress={() => setMonth(shiftMonth(month, 1))} hitSlop={8} style={styles.calNav} accessibilityRole="button" accessibilityLabel="Next month">
          <Text style={styles.calNavText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.grid} accessibilityLabel={`Period calendar, ${title}`}>
        {WEEK.map((d) => (
          <View key={d} style={styles.cell} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={styles.weekday}>{d}</Text>
          </View>
        ))}
        {monthGrid(month).map((d, i) => {
          if (!d) return <View key={`b${i}`} style={styles.cell} />;
          const mark = marks.get(d);
          const label = `${formatDay(d)}${mark === 'period' ? ', period' : mark === 'estimate' ? ', estimated start' : ''}`;
          return (
            <View key={d} style={styles.cell} accessible accessibilityLabel={label}>
              <View style={[styles.day, mark === 'period' && styles.dayPeriod, mark === 'estimate' && styles.dayEstimate, !mark && d === today && styles.dayToday]}>
                <Text style={[styles.dayText, mark === 'period' && styles.dayTextPeriod, mark === 'estimate' && styles.dayTextEstimate]}>{Number(d.slice(8))}</Text>
              </View>
            </View>
          );
        })}
      </View>
      <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.dayPeriod]} />
          <Text style={styles.small}>Period</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.dayEstimate]} />
          <Text style={styles.small}>Estimated start</Text>
        </View>
      </View>
    </View>
  );
}

/** One person's period logs: log, edit, end today, delete, a calendar and a labelled next-start estimate. */
export function PeriodsPanel({ personId, forName }: { personId: string; forName: string }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: periodsKey(personId), queryFn: () => vitalsApi.periods(personId) });
  const [form, setForm] = useState<{ editing: PeriodLog | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  // Set before the await, so a quick double tap sends one change.
  const endingNow = useRef(false);
  const today = istToday();
  const refresh = () => queryClient.invalidateQueries({ queryKey: periodsKey(personId) });

  if (q.isLoading) return <LoadingBlock label="Loading periods" />;
  if (!q.data) return <ErrorState message={q.error ? friendlyError(q.error) : 'We could not load the periods.'} onRetry={() => void q.refetch()} />;
  const { logs, estimate } = q.data;
  // "Ended today" only fits a period that can still end today (a log covers at most 15 days); older open logs are closed through Edit.
  const ongoing = logs.find((l) => !l.endDate && daysBetween(l.startDate, today) < MAX_PERIOD_DAYS);

  async function endToday() {
    if (!ongoing || endingNow.current) return;
    endingNow.current = true;
    setEnding(true);
    setNotice(null);
    try {
      await vitalsApi.editPeriod(ongoing.id, { endDate: today });
      await refresh();
    } catch (e) {
      setNotice(friendlyError(e, 'The period could not be saved. Please try again.'));
    } finally {
      endingNow.current = false;
      setEnding(false);
    }
  }

  function confirmRemove(l: PeriodLog) {
    Alert.alert('Delete this period?', `The period from ${formatDay(l.startDate)} is deleted for good.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setNotice(null);
          vitalsApi
            .removePeriod(l.id)
            .then(() => {
              setForm((f) => (f?.editing?.id === l.id ? null : f));
              return refresh();
            })
            .catch((e) => setNotice(friendlyError(e, 'The period could not be deleted. Please try again.')));
        },
      },
    ]);
  }

  return (
    <View style={styles.wrap}>
      <EstimateLine estimate={estimate} />
      {form ? (
        <PeriodForm
          key={form.editing?.id ?? 'new'}
          personId={personId}
          editing={form.editing}
          onCancel={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            void refresh();
          }}
        />
      ) : (
        <View style={styles.pair}>
          {ongoing ? (
            <View style={styles.flexItem}>
              <ActionButton label="Period ended today" busyLabel="Saving..." variant="soft" busy={ending} onPress={() => void endToday()} />
            </View>
          ) : null}
          <View style={styles.flexItem}>
            <ActionButton label="Log period" onPress={() => { setNotice(null); setForm({ editing: null }); }} />
          </View>
        </View>
      )}
      {notice ? <Notice tone="error">{notice}</Notice> : null}
      {q.isError ? <Notice tone="error">{friendlyError(q.error)} Showing what loaded earlier.</Notice> : null}
      <PeriodCalendar logs={logs} estimate={estimate} today={today} />
      {logs.length === 0 ? (
        <EmptyState title={`No periods logged yet for ${forName}`} />
      ) : (
        <View style={styles.list} accessibilityLabel="Logged periods">
          {logs.map((l) => {
            const n = periodDays(l, today);
            const extra = [`${n} ${n === 1 ? 'day' : 'days'}`, l.flow ? FLOW_LABEL[l.flow] : '', l.symptoms.map((s) => SYMPTOM_LABEL[s]).join(', ')].filter(Boolean).join(' · ');
            return (
              <View key={l.id} style={styles.row} testID={`period-${l.id}`}>
                <View style={styles.flexItem}>
                  <Text style={styles.strong}>{formatDay(l.startDate)}{l.endDate ? ` – ${formatDay(l.endDate)}` : ' · still going'}</Text>
                  <Text style={styles.small}>{extra}</Text>
                </View>
                <Pressable
                  onPress={() => { setNotice(null); setForm({ editing: l }); }}
                  hitSlop={8}
                  style={styles.rowBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit the period from ${formatDay(l.startDate)}`}>
                  <Text style={styles.link}>Edit</Text>
                </Pressable>
                <Pressable
                  onPress={() => confirmRemove(l)}
                  hitSlop={8}
                  style={styles.rowBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete the period from ${formatDay(l.startDate)}`}>
                  <Text style={styles.removeText}>Delete</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  flexItem: { flex: 1, minWidth: 0 },
  pair: { flexDirection: 'row', gap: 10 },
  form: { gap: 12, padding: 14, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  card: { gap: 8, padding: 12, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  label: { ...Type.bodyStrong, color: Colors.ink },
  strong: { ...Type.bodyStrong, color: Colors.ink },
  small: { ...Type.caption, color: Colors.inkMuted },
  link: { ...Type.bodyStrong, color: Colors.primary },
  estimate: { gap: 2, paddingHorizontal: 14, paddingVertical: 10, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.primarySoft },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calNav: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  calNavText: { fontFamily: Fonts.regular, fontSize: 22, color: Colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 2, alignItems: 'center', justifyContent: 'center' },
  weekday: { ...Type.caption, color: Colors.inkSubtle },
  day: { width: '100%', height: '100%', maxWidth: 40, maxHeight: 40, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center' },
  dayPeriod: { backgroundColor: ROSE },
  dayEstimate: { borderWidth: 2, borderStyle: 'dashed', borderColor: ROSE },
  dayToday: { borderWidth: 1, borderColor: Colors.inkSubtle },
  dayText: { ...Type.small, color: Colors.ink },
  dayTextPeriod: { color: '#ffffff', fontFamily: Fonts.bold },
  dayTextEstimate: { color: ROSE_INK, fontFamily: Fonts.bold },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: Radius.full },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 12, paddingRight: 4, paddingVertical: 8, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  rowBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { ...Type.bodyStrong, color: Colors.dangerInk },
});
