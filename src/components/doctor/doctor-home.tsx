import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { ConsultationRow } from '@/components/doctor/consultation-row';
import { InstantSwitch, useInstantDesk } from '@/components/doctor/instant-desk';
import { Card } from '@/components/doctor/ui';
import { Colors, Radius } from '@/constants/theme';
import { useDoctorConsultations } from '@/hooks/use-doctor-consultations';
import { useDoctorMe } from '@/hooks/use-doctor-me';
import { friendlyError } from '@/lib/consult/api';
import { lastDecision, pendingChange } from '@/lib/consult/changes';
import type { DoctorChangeKind, DoctorMe } from '@/lib/consult/types';

const LINKS: { label: string; hint: string; href: any; change?: DoctorChangeKind }[] = [
  { label: 'Consultations', hint: 'Upcoming and past bookings', href: '/doctor/consultations' },
  { label: 'Patients', hint: 'People you have seen or are booked to see', href: '/doctor/patients' },
  { label: 'Reviews', hint: 'What patients said after their consultation', href: '/doctor/reviews' },
  { label: 'Earnings', hint: 'What DocNow owes you each month, and what is paid', href: '/doctor/earnings' },
  { label: 'Weekly hours', hint: 'Set when patients can book you', href: '/doctor/hours', change: 'AVAILABILITY' },
  { label: 'Your profile', hint: 'Photo, gender and the details patients see', href: '/doctor/profile', change: 'PROFILE' },
  { label: 'Leave', hint: 'Block days or times you are away', href: '/doctor/leave' },
];

/** News about a change sent for approval, shown on its link: waiting, or not approved. */
function changeNews(me: DoctorMe, kind: DoctorChangeKind | undefined): { text: string; tone: 'waiting' | 'rejected' } | null {
  if (!kind) return null;
  if (pendingChange(me.changeRequests, kind)) return { text: 'Change waiting for approval', tone: 'waiting' };
  if (lastDecision(me.changeRequests, kind)?.status === 'REJECTED') return { text: 'Last change not approved', tone: 'rejected' };
  return null;
}

export function DoctorHome() {
  const me = useDoctorMe();
  const next = useDoctorConsultations('upcoming');
  const desk = useInstantDesk();

  if (me.isLoading) return <LoadingBlock label="Loading your doctor page" />;
  if (!me.data) {
    return <View style={styles.pad}><ErrorState message={me.error ? friendlyError(me.error) : 'We could not load your doctor page.'} onRetry={() => void me.refetch()} /></View>;
  }
  const first = next.items[0];
  const refresh = () => {
    void me.refetch();
    void next.refetch();
    desk?.refresh();
  };

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={me.isRefetching || next.isRefetching} onRefresh={refresh} tintColor={Colors.primary} />}>
      <Text style={styles.title} accessibilityRole="header">Hello, {me.data.displayName}</Text>

      <InstantSwitch />

      <Card>
        <Text style={styles.heading} accessibilityRole="header">Next consultation</Text>
        {next.isLoading ? (
          <LoadingBlock label="Loading" />
        ) : next.error ? (
          <ErrorState message={friendlyError(next.error)} onRetry={() => void next.refetch()} />
        ) : first ? (
          <ConsultationRow item={first} />
        ) : (
          <Text style={styles.muted}>Nothing booked yet. When a patient books you, it shows here.</Text>
        )}
      </Card>

      {LINKS.map((l) => {
        const news = changeNews(me.data!, l.change);
        return (
          <Pressable
            key={l.label}
            style={styles.row}
            onPress={() => router.push(l.href)}
            accessibilityRole="button"
            accessibilityLabel={`${l.label}. ${news ? `${news.text}. ` : ''}${l.hint}`}>
            <Text style={styles.rowTitle}>{l.label}</Text>
            {news ? <Text style={news.tone === 'waiting' ? styles.waiting : styles.rejected}>{news.text}</Text> : null}
            <Text style={styles.muted}>{l.hint}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  pad: { padding: 16 },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: Colors.foreground },
  heading: { fontSize: 14, fontWeight: '700', color: Colors.mutedForeground, textTransform: 'uppercase' },
  muted: { color: Colors.mutedForeground },
  row: { gap: 2, padding: 16, minHeight: 56, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.muted },
  rowTitle: { fontWeight: '700', color: Colors.foreground },
  waiting: { fontWeight: '600', color: Colors.warningInk },
  rejected: { fontWeight: '600', color: Colors.dangerInk },
});
