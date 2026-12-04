import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Badge } from '@/components/consult/badge';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { MonthStepper, RowsList, TotalsList } from '@/components/doctor/earnings';
import { ActionButton, Card, Notice } from '@/components/doctor/ui';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { useDoctorMe } from '@/hooks/use-doctor-me';
import { doctor, friendlyError } from '@/lib/consult/api';
import {
  NOTHING_DUE, contractExplained, contractInWords, istDate, istMonth, monthName, shiftMonth, statementCsv, statementFileName, statusText,
} from '@/lib/consult/settlement';
import { shareCsv } from '@/lib/consult/shareFile';
import { serverNow } from '@/lib/consult/time';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

/** How far back the month stepper goes, as on the website's month list. */
const MONTHS_BACK = 23;

/**
 * The doctor's earnings and settlement (P13, scope screen 48): one IST month at a time, with the
 * totals, each row, whether it is paid, and the statement as a CSV through the share sheet.
 * DocNow's margin is never shown (the API leaves it out).
 */
export default function DoctorEarningsScreen() {
  const me = useDoctorMe();
  // The server's clock decides which month is "this month", not a phone set to the wrong date.
  const current = istMonth(new Date(serverNow()));
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? current;
  // No placeholder: last month's numbers must never show under this month's name.
  const q = useQuery({ queryKey: ['doctor', 'earnings', month], queryFn: () => doctor.earnings(month), staleTime: 0 });
  const m = q.data && q.data.month === month ? q.data : null;
  const pull = usePullRefresh(() => q.refetch());
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  const status = m ? statusText(m.status, m.paid) : null;
  const nothingDue = m?.paid?.reference === NOTHING_DUE;
  const model = m?.contract?.model ?? null;

  const changeMonth = (next: string) => {
    setShareError(null);
    setPicked(next === current ? null : next);
  };

  const share = async () => {
    if (!m || sharing) return;
    setSharing(true);
    setShareError(null);
    try {
      await shareCsv(statementCsv(m, me.data?.displayName ?? 'Doctor'), statementFileName(m.month), `Earnings, ${monthName(m.month)}`);
    } catch (e) {
      setShareError(e instanceof Error && e.message ? e.message : 'Could not share the statement. Please try again.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
      <Text style={styles.intro}>What DocNow owes you each month. Months follow Indian time.</Text>
      <MonthStepper month={month} latest={current} oldest={shiftMonth(current, -MONTHS_BACK)} onChange={changeMonth} />

      {!m && q.isLoading ? <LoadingBlock label="Loading your earnings" /> : null}
      {!m && q.error ? <ErrorState message={friendlyError(q.error)} onRetry={() => void q.refetch()} /> : null}
      {!m && q.data && !q.isFetching ? (
        <ErrorState message="We could not load this month. Please try again." onRetry={() => void q.refetch()} />
      ) : null}

      {m && status ? (
        <>
          <Card>
            <View style={styles.head}>
              <Text style={styles.title} accessibilityRole="header">{monthName(m.month)}</Text>
              <Badge tone={status.tone}>{status.label}</Badge>
            </View>
            {m.status === 'OPEN' ? (
              <Text style={styles.muted}>
                {m.month === current
                  ? 'This month is still running. The amounts below are an estimate until DocNow closes the month.'
                  : 'This month is over but not closed yet. The amounts below are an estimate until DocNow closes it.'}
              </Text>
            ) : null}
            {m.status === 'CLOSED' ? <Text style={styles.muted}>The amounts are final. DocNow will transfer the payable amount to your bank account.</Text> : null}
            {m.status === 'PAID' && m.paid && !nothingDue ? (
              <Text style={styles.body} selectable>
                Transferred on <Text style={styles.strong}>{istDate(m.paid.paidAt)}</Text>, bank reference <Text style={styles.strong}>{m.paid.reference}</Text>.
              </Text>
            ) : null}
            {nothingDue ? <Text style={styles.muted}>There was nothing to transfer for this month.</Text> : null}
            <View style={styles.terms}>
              <Text style={styles.caption}>Your pay terms</Text>
              <Text style={styles.strongBody}>{contractInWords(m.contract)}</Text>
              <Text style={styles.caption}>{contractExplained(m.contract)}</Text>
            </View>
          </Card>

          <Card>
            <Text style={styles.title} accessibilityRole="header">Totals</Text>
            <TotalsList totals={m.totals} model={model} status={m.status} />
          </Card>

          <Card>
            <Text style={styles.title} accessibilityRole="header">Details</Text>
            <RowsList entries={m.entries} planned={m.planned} model={model} status={m.status} usage={m.usage} />
            <ActionButton label="Share statement (CSV)" busyLabel="Preparing statement" busy={sharing} variant="soft" onPress={() => void share()} />
            {shareError ? <Notice tone="error">{shareError}</Notice> : null}
          </Card>

          <Notice tone="info">
            A no-show penalty applies when you never join a booked consult (joining late is not penalised), and it is higher after the first few in a month. Questions about a row? Contact DocNow support.
          </Notice>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.surfaceSubtle },
  content: { gap: Space[4], padding: Space[4] },
  intro: { ...Type.small, color: Colors.inkMuted },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Space[2] },
  title: { ...Type.titleSm, color: Colors.ink },
  muted: { ...Type.small, color: Colors.inkMuted },
  body: { ...Type.small, color: Colors.ink },
  strong: { fontFamily: Fonts.semibold },
  strongBody: { ...Type.bodyStrong, fontFamily: Fonts.semibold, color: Colors.ink },
  caption: { ...Type.caption, fontFamily: Fonts.regular, color: Colors.inkMuted },
  terms: { gap: 2, paddingHorizontal: Space[4], paddingVertical: Space[3], borderRadius: Radius.md, backgroundColor: Colors.surfaceSubtle },
});
