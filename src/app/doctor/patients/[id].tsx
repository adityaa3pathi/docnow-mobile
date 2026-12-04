import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChevronRight, FileText } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Badge } from '@/components/consult/badge';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { doctor, friendlyError } from '@/lib/consult/api';
import { doctorStatusLabel } from '@/lib/consult/doctorConsultations';
import { formatIstDateTime } from '@/lib/consult/time';
import { followUpLine } from '@/lib/consult/followUp';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

const TYPE_LABEL = { VIDEO: 'Video', AUDIO: 'Audio', CHAT: 'Chat' } as const;

/** One patient: this doctor's own visits with them, each opening the consultation. */
export default function DoctorPatientScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ['doctor', 'patient', id], queryFn: () => doctor.patient(id!), enabled: !!id });

  const pull = usePullRefresh(() => q.refetch());
  if (q.isLoading) return <LoadingBlock variant="screen" label="Loading patient" />;
  if (!q.data) {
    return (
      <View style={styles.pad}>
        <ErrorState message={q.error ? friendlyError(q.error) : 'We could not load this patient.'} onRetry={() => void q.refetch()} />
      </View>
    );
  }
  const { patient, visits } = q.data;
  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">{patient.name}</Text>
        <Text style={styles.small}>{patient.age} years · {patient.gender}</Text>
        <Text style={styles.small}>Your visits only. Their full DocNow record opens from a booking they shared it for.</Text>
      </View>
      <Text style={styles.heading} accessibilityRole="header">Your visits ({visits.length})</Text>
      {visits.length === 0 ? <EmptyState title="No visits with you" body="A booking moved to another doctor no longer shows here." /> : null}
      {visits.map((v) => {
        const status = doctorStatusLabel(v.status);
        return (
          <Pressable
            key={v.id}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            onPress={() => router.push({ pathname: '/doctor/consultations/[id]', params: { id: v.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${formatIstDateTime(v.startsAt)}, ${TYPE_LABEL[v.type]} consultation, ${status.label}`}>
            <View style={styles.flexItem}>
              <Text style={styles.when}>{formatIstDateTime(v.startsAt)}</Text>
              <Text style={styles.small}>{TYPE_LABEL[v.type]} consultation</Text>
              {v.diagnosis ? <Text style={styles.body}><Text style={styles.strong}>Diagnosis: </Text>{v.diagnosis}</Text> : null}
              {!v.diagnosis && v.complaints ? <Text style={styles.body}><Text style={styles.strong}>Complaints: </Text>{v.complaints}</Text> : null}
              {v.prescription ? (
                <View style={styles.rxRow}>
                  <FileText size={13} color={Colors.primary} />
                  <Text style={styles.rx}>Prescription v{v.prescription.version}</Text>
                </View>
              ) : null}
              {followUpLine(v) ? <Text style={styles.small}>{followUpLine(v)}</Text> : null}
            </View>
            <View style={styles.side}>
              <Badge tone={status.tone}>{status.label}</Badge>
              <ChevronRight size={20} color={Colors.mutedForeground} />
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  flexItem: { flex: 1, minWidth: 0, gap: 2 },
  pad: { flex: 1, padding: 16, backgroundColor: Colors.background },
  content: { padding: 16, gap: 10 },
  card: { gap: 4, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.title, color: Colors.ink },
  heading: { ...Type.bodyStrong, color: Colors.ink },
  small: { ...Type.caption, color: Colors.inkMuted },
  body: { ...Type.small, color: Colors.ink },
  strong: { fontFamily: Fonts.bold },
  rxRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rx: { ...Type.caption, color: Colors.primary },
  when: { fontFamily: Fonts.semibold, color: Colors.foreground },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.muted, backgroundColor: Colors.background },
  pressed: { opacity: 0.7 },
  side: { alignItems: 'flex-end', gap: 6 },
});
