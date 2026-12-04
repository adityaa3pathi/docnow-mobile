/**
 * One month's settlement for the doctor's Earnings screen (P13): a month stepper, the totals, then
 * each row with a plain label. An open month's month-end rows are shown apart as an estimate.
 * Mirrors the website's components/consult/settlement/Statement.tsx (doctor wording only).
 */
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Badge } from '@/components/consult/badge';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { formatIstDay } from '@/lib/consult/time';
import {
  isMonthEndRow, money, moneyA11y, monthName, plannedRowLabel, rowLabel, shiftMonth, signedMoney,
  type LedgerRow, type MonthStatus, type PayModel, type PlannedRow, type SubscriptionUsage, type Totals,
} from '@/lib/consult/settlement';

/** Previous and next buttons around the month; nothing after `latest` or before `oldest`. */
export function MonthStepper({ month, latest, oldest, onChange }: { month: string; latest: string; oldest: string; onChange: (m: string) => void }) {
  const canBack = month > oldest;
  const canNext = month < latest;
  return (
    <View style={styles.stepper}>
      <Pressable
        style={[styles.step, !canBack && styles.off]}
        disabled={!canBack}
        onPress={() => onChange(shiftMonth(month, -1))}
        accessibilityRole="button"
        accessibilityLabel="Previous month"
        accessibilityState={{ disabled: !canBack }}
        hitSlop={4}>
        <ChevronLeft size={20} color={Colors.ink} />
      </Pressable>
      <Text style={styles.stepMonth} accessibilityRole="header" testID="earnings-month">{monthName(month)}</Text>
      <Pressable
        style={[styles.step, !canNext && styles.off]}
        disabled={!canNext}
        onPress={() => onChange(shiftMonth(month, 1))}
        accessibilityRole="button"
        accessibilityLabel="Next month"
        accessibilityState={{ disabled: !canNext }}
        hitSlop={4}>
        <ChevronRight size={20} color={Colors.ink} />
      </Pressable>
    </View>
  );
}

function Line({ label, paise, value, strong, hint, bad }: { label: string; paise?: number; value?: string; strong?: boolean; hint?: string; bad?: boolean }) {
  const shown = value ?? money(paise ?? 0);
  const spoken = value ?? moneyA11y(paise ?? 0);
  return (
    <View style={styles.line} accessible accessibilityLabel={`${label}: ${spoken}${hint ? `. ${hint}` : ''}`}>
      <View style={styles.lineLabel}>
        <Text style={strong ? styles.strongLabel : styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Text style={[strong ? styles.strongValue : styles.value, bad && styles.bad]}>{shown}</Text>
    </View>
  );
}

/** The month's totals, in the website's order and wording. */
export function TotalsList({ totals: t, model, status }: { totals: Totals; model: PayModel | null; status: MonthStatus }) {
  const estimate = status === 'OPEN';
  return (
    <View testID="earnings-totals">
      <Line label="Consults" value={String(t.consultCount)} />
      <Line label="Consult earnings" paise={t.earningsPaise} hint={model === 'PAYROLL' ? 'Fees go to DocNow under payroll' : undefined} />
      <Line label="No-show penalties" paise={t.penaltiesPaise} bad={t.penaltiesPaise < 0} />
      {model === 'PAYROLL' || t.payrollPaise !== 0 ? <Line label={estimate ? 'Salary or hours (estimate)' : 'Salary or hours'} paise={t.payrollPaise} /> : null}
      {model === 'SUBSCRIPTION' || t.subscriptionPaise !== 0 ? (
        <Line label={estimate ? 'Subscription fee and extras (estimate)' : 'Subscription fee and extras'} paise={t.subscriptionPaise} />
      ) : null}
      <Line label="Adjustments" paise={t.adjustmentsPaise} />
      <Line label="Carried in from last month" paise={t.carryInPaise} bad={t.carryInPaise < 0} />
      <Line label={estimate ? 'Payable (estimate)' : 'Payable'} paise={t.payablePaise} strong />
      <Line
        label="Carried to next month"
        paise={t.carryOutPaise}
        bad={t.carryOutPaise < 0}
        hint={t.carryOutPaise < 0 ? 'You owe this. It comes off next month’s payout.' : undefined}
      />
    </View>
  );
}

function Row({ label, sub, paise, testID }: { label: string; sub?: string; paise: number; testID?: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}${sub ? `, ${sub}` : ''}: ${paise > 0 ? 'plus ' : ''}${moneyA11y(paise)}`} testID={testID}>
      <View style={styles.lineLabel}>
        <Text style={styles.rowTitle}>{label}</Text>
        {sub ? <Text style={styles.hint}>{sub}</Text> : null}
      </View>
      <Text style={[styles.rowAmount, paise < 0 && styles.bad]}>{signedMoney(paise)}</Text>
    </View>
  );
}

/** The rows, oldest first, then (open month only) the month-end rows as an estimate. */
export function RowsList({ entries, planned, model, status, usage }: {
  entries: LedgerRow[];
  planned: PlannedRow[];
  model: PayModel | null;
  status: MonthStatus;
  usage: SubscriptionUsage | null;
}) {
  const showPlanned = status === 'OPEN' && planned.length > 0;
  return (
    <View style={styles.rows}>
      {usage ? (
        <Text style={styles.body}>
          Plan consults: <Text style={styles.strong}>used {usage.used} of {usage.included}</Text>
          {usage.used > usage.included ? <Text style={styles.hint}> ({usage.used - usage.included} extra)</Text> : null}
        </Text>
      ) : null}
      {entries.length === 0 && !showPlanned ? (
        <Text style={styles.empty}>Nothing in this month yet.</Text>
      ) : (
        <View>
          {entries.map((r) => {
            const { label, detail } = rowLabel(r, model);
            const when = isMonthEndRow(r.kind) ? 'Month end' : formatIstDay(r.eventAt);
            return <Row key={r.id} label={label} sub={detail ? `${when} · ${detail}` : when} paise={r.amountPaise} testID={`earning-${r.id}`} />;
          })}
        </View>
      )}
      {showPlanned ? (
        <View style={styles.estimate} testID="earnings-estimate">
          <View style={styles.estimateHead}>
            <Text style={styles.strongLabel}>Month end</Text>
            <Badge tone="info">Estimate</Badge>
          </View>
          <Text style={styles.hint}>Worked out from the month so far. The final amounts are set when the month closes.</Text>
          {planned.map((r, i) => {
            const { label, detail } = plannedRowLabel(r, model);
            return <Row key={`${r.kind}-${r.note}-${i}`} label={`${label} (estimate)`} sub={detail} paise={r.amountPaise} />;
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: Space[2] },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  off: { opacity: 0.4 },
  stepMonth: { ...Type.titleSm, flex: 1, textAlign: 'center', color: Colors.ink },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Space[4], paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  lineLabel: { flex: 1, minWidth: 0 },
  label: { ...Type.small, color: Colors.inkMuted },
  strongLabel: { ...Type.bodyStrong, fontFamily: Fonts.semibold, color: Colors.ink },
  hint: { ...Type.caption, fontFamily: Fonts.regular, color: Colors.inkMuted },
  value: { ...Type.small, fontFamily: Fonts.medium, color: Colors.ink, fontVariant: ['tabular-nums'] },
  strongValue: { ...Type.titleSm, fontFamily: Fonts.bold, color: Colors.ink, fontVariant: ['tabular-nums'] },
  bad: { color: Colors.dangerInk },
  rows: { gap: Space[3] },
  body: { ...Type.small, color: Colors.ink },
  strong: { fontFamily: Fonts.semibold },
  empty: { ...Type.small, color: Colors.inkMuted, textAlign: 'center', paddingVertical: Space[6] },
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: Space[3], paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  rowTitle: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.ink },
  rowAmount: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.ink, fontVariant: ['tabular-nums'] },
  estimate: { gap: Space[1], padding: Space[3], borderRadius: Radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.borderStrong },
  estimateHead: { flexDirection: 'row', alignItems: 'center', gap: Space[2] },
});
