import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FileText, TriangleAlert, Users } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Badge } from '@/components/consult/badge';
import { CallRoomView } from '@/components/consult/call-room-view';
import { ChatPanel } from '@/components/consult/chat-panel';
import { PrescriptionView } from '@/components/consult/prescription-view';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { AllergyAlert } from '@/components/doctor/allergy-alert';
import { AttachmentGallery } from '@/components/doctor/attachment-gallery';
import { PrescriptionPad, type IssuedResult } from '@/components/doctor/prescription-pad';
import { SharedRecordPanel } from '@/components/doctor/shared-record-panel';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { NotificationPrompt } from '@/components/notifications/notification-prompt';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { doctor, friendlyError } from '@/lib/consult/api';
import { CHAT_STATUSES, LIVE_CHAT_STATUSES } from '@/lib/consult/chat';
import {
  canWritePrescription,
  patientWaiting,
  presencePollMs,
  primaryAction,
  workspaceBadge,
} from '@/lib/consult/doctorWorkspace';
import { formatIstDay, formatIstTime, serverNow } from '@/lib/consult/time';
import { reportsApi } from '@/lib/tests/api';
import type { DoctorConsultationRecord, JoinResponse } from '@/lib/consult/types';
import { hapticImpact, hapticNotify, ImpactFeedbackStyle, NotificationFeedbackType } from '@/lib/haptics';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

type Note = { tone: 'info' | 'success' | 'warning' | 'error'; text: string };

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, muted && styles.rowMuted]}>{value}</Text>
    </View>
  );
}

function Tags({ items }: { items: string[] }) {
  return (
    <View style={styles.tags}>
      {items.map((x) => (
        <View key={x} style={styles.tag}>
          <Text style={styles.tagText}>{x}</Text>
        </View>
      ))}
    </View>
  );
}

function PreCallSummary({ record }: { record: DoctorConsultationRecord }) {
  const note = record.note;
  const p = record.patient;
  const conditions = p.chronicConditions ?? [];
  const medicines = p.currentMedications ?? [];
  const reports = record.attachedReports ?? [];
  const documents = record.attachments ?? [];
  // Allergies have their own banner, which also says when nobody has asked.
  const hasIntake = conditions.length + medicines.length + documents.length > 0 || !!p.bloodGroup;
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">Pre-call summary</Text>
      <AllergyAlert allergies={p.allergies} allergiesConfirmedAt={p.allergiesConfirmedAt} />
      {record.caregiver ? (
        <View style={styles.caregiver} testID="dossier-caregiver">
          <Users size={16} color={Colors.primary} />
          <Text style={styles.caregiverText}>
            Booked by {record.caregiver.name} (patient is their {record.caregiver.relation.toLowerCase()}).{' '}
            {record.caregiver.joinedAt ? 'They are in the call to assist.' : record.caregiver.coJoining ? 'They plan to join to assist.' : 'They are not joining.'}
            {p.preferredLanguage === 'hi' ? ' Prefers Hindi.' : ''}
          </Text>
        </View>
      ) : null}
      {conditions.length ? (
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Conditions</Text>
          <Tags items={conditions} />
        </View>
      ) : null}
      {medicines.length ? (
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Current medicines</Text>
          <Tags items={medicines} />
        </View>
      ) : null}
      {p.bloodGroup ? <Row label="Blood group" value={p.bloodGroup} /> : null}
      {documents.length ? <AttachmentGallery attachments={documents} /> : null}
      {reports.length ? (
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Shared reports</Text>
          {reports.map((r) => (
            <Pressable
              key={r.id}
              onPress={() => void WebBrowser.openBrowserAsync(reportsApi.publicUrl(r.viewToken))}
              accessibilityRole="link"
              accessibilityLabel={`Open report ${r.label}`}>
              <View style={styles.reportRow}>
                <FileText size={15} color={Colors.primary} />
                <Text style={styles.reportLink}>
                  {r.label} · {formatIstDay(r.date)}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Row
        label="Chief complaint"
        value={note?.complaints || 'Not recorded yet. Ask at the start of the call.'}
        muted={!note?.complaints}
      />
      {note?.findings ? <Row label="Examination" value={note.findings} /> : null}
      {note?.diagnosis ? <Row label="Working diagnosis" value={note.diagnosis} /> : null}
      {!hasIntake ? (
        <View style={styles.intakeNote}>
          <TriangleAlert size={16} color="#92400e" />
          <Text style={styles.intakeText}>
            No medical history was shared at booking. Ask about long-term conditions and current medicines before
            prescribing.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function DoctorConsultationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [call, setCall] = useState<JoinResponse | null>(null);
  const [joining, setJoining] = useState(false);
  const [ending, setEnding] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [completeAfterCall, setCompleteAfterCall] = useState(false);
  const [showRx, setShowRx] = useState(false);
  const [now, setNow] = useState(() => serverNow());
  const inCall = call !== null;
  const chat = useMemo(() => doctor.chat(id), [id]);

  const query = useQuery({
    queryKey: ['doctor', 'consultation', id],
    queryFn: () => doctor.consultation(id),
    enabled: !!id,
    refetchInterval: (q) => presencePollMs(q.state.data, inCall),
  });
  const record = query.data;
  const { refetch } = query;
  const pull = usePullRefresh(() => refetch());

  useAppActive(() => void refetch());

  // The join button depends on the clock, so the page re-reads it every 15 seconds.
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 15_000);
    return () => clearInterval(t);
  }, []);

  // A gentle buzz the moment the patient walks into the room while the doctor is elsewhere on the page.
  const waiting = record ? patientWaiting(record, inCall) : false;
  const wasWaiting = useRef(waiting);
  useEffect(() => {
    if (waiting && !wasWaiting.current) hapticNotify(NotificationFeedbackType.Warning);
    wasWaiting.current = waiting;
  }, [waiting]);

  const refreshLists = () => void queryClient.invalidateQueries({ queryKey: ['doctor', 'consultations'] });

  async function join() {
    setJoining(true);
    setNote(null);
    try {
      const res = await doctor.join(id);
      hapticImpact(ImpactFeedbackStyle.Medium);
      setCall(res);
    } catch (e) {
      hapticNotify(NotificationFeedbackType.Error);
      setNote({ tone: 'error', text: friendlyError(e) });
    } finally {
      setJoining(false);
    }
  }

  async function complete(): Promise<boolean> {
    setEnding(true);
    try {
      await doctor.end(id);
      hapticNotify(NotificationFeedbackType.Success);
      setNote({ tone: 'success', text: 'Consultation marked complete.' });
      return true;
    } catch (e) {
      setNote({ tone: 'warning', text: friendlyError(e) });
      return false;
    } finally {
      setEnding(false);
      void refetch();
      refreshLists();
    }
  }

  /** After a crash inside the call: back to the visit page, without completing the visit. */
  function closeCrashedCall() {
    setCall(null);
    void refetch();
    refreshLists();
  }

  function leaveCall() {
    setCall(null);
    void refetch();
    refreshLists();
    if (completeAfterCall) {
      setCompleteAfterCall(false);
      void complete();
    }
  }

  function handleIssued(result: IssuedResult) {
    if (inCall) {
      setCompleteAfterCall(true);
      setNote({ tone: 'success', text: 'Prescription issued. The visit is marked complete when you end the call.' });
    } else if (result.completed) {
      setNote({ tone: 'success', text: 'Prescription issued and consultation completed.' });
    } else if (result.completeError) {
      setNote({ tone: 'warning', text: `Prescription issued. ${friendlyError(result.completeError)}` });
    } else {
      setNote({ tone: 'success', text: 'Prescription issued and sent to the patient.' });
    }
    setShowRx(true);
    void refetch();
    refreshLists();
  }

  const screen = <Stack.Screen options={{ title: record?.patient.name ?? 'Consultation' }} />;

  if (query.isLoading) return <LoadingBlock variant="screen" label="Loading consultation" />;
  if (!record) {
    return (
      <View style={styles.pad}>
        {screen}
        <ErrorState message={query.error ? friendlyError(query.error) : 'We could not load this consultation.'} onRetry={() => void refetch()} />
      </View>
    );
  }

  const badge = workspaceBadge(record, inCall);
  const action = primaryAction(record, now, inCall);
  const when = `${formatIstDay(record.startsAt)}, ${formatIstTime(record.startsAt)} – ${formatIstTime(record.slot.endsAt)} IST`;
  const upcoming = record.status === 'CONFIRMED' || record.status === 'WAITING';
  const canEnd = record.status === 'IN_PROGRESS' && !!record.patientJoinedAt && !inCall && !completeAfterCall;
  const callLabel = record.type === 'AUDIO' ? 'Audio' : 'Video';

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
      {screen}

      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{record.patient.name.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.name} accessibilityRole="header">{record.patient.name}</Text>
            <Text style={styles.meta}>{record.patient.age} yrs · {record.patient.gender}</Text>
          </View>
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </View>
        <Text style={styles.when}>{when}</Text>
        <Text style={styles.meta}>{record.isInstant ? `Instant ${callLabel.toLowerCase()}` : callLabel} consultation</Text>
        {record.isInstant && record.instantReason ? <Text style={styles.meta}>Reason: {record.instantReason}</Text> : null}
      </View>

      {waiting ? (
        <View style={styles.waitingBanner} accessibilityLiveRegion="polite" accessibilityRole="alert">
          <View style={styles.liveDot} />
          <Text style={styles.waitingText}>{record.patient.name} is in the room and waiting for you</Text>
        </View>
      ) : upcoming && !record.patientJoinedAt ? (
        <Text style={styles.presenceIdle}>The patient has not joined yet. This page updates by itself.</Text>
      ) : null}

      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}

      {action.kind === 'join' ? (
        <ActionButton
          label={action.rejoin ? `Rejoin ${callLabel} Consultation` : `Join ${callLabel} Consultation`}
          busyLabel="Connecting..."
          busy={joining}
          onPress={() => void join()}
        />
      ) : null}
      {action.kind === 'opens-soon' ? (
        <View style={styles.opensSoon}>
          <Text style={styles.opensSoonText}>The room opens at {formatIstTime(action.opensAt)}. Join from here.</Text>
        </View>
      ) : null}
      {canEnd ? (
        <ActionButton label="Mark consultation complete" variant="soft" busy={ending} busyLabel="Completing..." onPress={() => void complete()} />
      ) : null}

      {/* Outside the call: messages sent while waiting, then the read-only transcript (part of the record). */}
      {!inCall && CHAT_STATUSES.includes(record.status) ? <ChatPanel api={chat} live={LIVE_CHAT_STATUSES.includes(record.status)} hideWhenEmpty /> : null}

      {upcoming ? (
        <NotificationPrompt
          title="Get alerted when your patient joins"
          body="Turn on notifications to hear a call alert the moment your patient enters the room."
        />
      ) : null}

      <PreCallSummary record={record} />
      {/* Loads only when the doctor asks: each look is logged and shown to the patient. */}
      <SharedRecordPanel key={record.id} consultationId={record.id} />

      {record.prescription ? (
        <View style={styles.card}>
          <View style={styles.cardHeadRow}>
            <Text style={styles.cardTitle}>Prescription v{record.prescription.version}</Text>
            <ActionButton label={showRx ? 'Hide' : 'View Issued Prescription'} variant="soft" onPress={() => setShowRx((s) => !s)} />
          </View>
          {showRx ? <PrescriptionView prescription={record.prescription} /> : null}
        </View>
      ) : canWritePrescription(record) && !inCall ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle} accessibilityRole="header">
            {record.status === 'COMPLETED' ? 'Update notes & write prescription' : 'Prescription pad'}
          </Text>
          <PrescriptionPad
            consultationId={record.id}
            initialNote={record.note}
            patient={record.patient}
            followUpRange={record.followUpRange}
            completeOnIssue={record.status === 'IN_PROGRESS' && !!record.patientJoinedAt}
            onIssued={handleIssued}
          />
        </View>
      ) : upcoming ? (
        <Text style={styles.presenceIdle}>The prescription pad opens once the call has started.</Text>
      ) : null}

      <CallRoomView
        visible={inCall}
        url={call?.url ?? ''}
        token={call?.token ?? ''}
        role={call?.role ?? 'doctor'}
        consultationId={record.id}
        otherPartyName={record.patient.name}
        onLeave={leaveCall}
        onClose={closeCrashedCall}
        toolsLabel="Prescription pad"
        chat={chat}
        alert={<AllergyAlert variant="overlay" allergies={record.patient.allergies} allergiesConfirmedAt={record.patient.allergiesConfirmedAt} />}
        renderTools={({ publish }) =>
          record.prescription ? (
            <PrescriptionView prescription={record.prescription} />
          ) : (
            <PrescriptionPad
              consultationId={record.id}
              initialNote={record.note}
              patient={record.patient}
              followUpRange={record.followUpRange}
              publish={publish}
              completeOnIssue={false}
              onIssued={handleIssued}
            />
          )
        }
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  pad: { flex: 1, padding: 16, backgroundColor: Colors.background },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  header: { gap: 6, padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: Radius.full, backgroundColor: Colors.primarySubtle, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 18, fontFamily: Fonts.bold, color: Colors.primary },
  name: { fontSize: 18, fontFamily: Fonts.bold, color: Colors.foreground },
  meta: { fontFamily: Fonts.regular, fontSize: 13, color: Colors.mutedForeground },
  when: { fontSize: 14, fontFamily: Fonts.bold, color: Colors.foreground, marginTop: 4 },
  waitingBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: Radius.lg, backgroundColor: Colors.successTint },
  liveDot: { width: 10, height: 10, borderRadius: Radius.full, backgroundColor: Colors.success },
  waitingText: { flex: 1, fontFamily: Fonts.bold, color: '#166534' },
  presenceIdle: { fontFamily: Fonts.regular, fontSize: 13, color: Colors.mutedForeground, textAlign: 'center' },
  opensSoon: { padding: 14, borderRadius: Radius.lg, backgroundColor: Colors.primaryTint, alignItems: 'center' },
  opensSoonText: { color: Colors.primary, fontFamily: Fonts.bold },
  card: { gap: 12, padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border },
  cardHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 16, fontFamily: Fonts.bold, color: Colors.foreground },
  row: { gap: 2 },
  rowLabel: { fontSize: 12, fontFamily: Fonts.bold, color: Colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.4 },
  rowValue: { fontFamily: Fonts.regular, fontSize: 14, color: Colors.foreground, lineHeight: 20 },
  rowMuted: { color: Colors.mutedForeground, fontStyle: 'italic' },
  caregiver: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: Radius.md, backgroundColor: Colors.primaryTint },
  caregiverText: { flex: 1, fontFamily: Fonts.regular, fontSize: 13, color: Colors.foreground, lineHeight: 18 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.cardMuted },
  tagText: { fontSize: 12, fontFamily: Fonts.bold, color: Colors.foreground },
  reportRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reportLink: { fontSize: 14, fontFamily: Fonts.bold, color: Colors.primary, paddingVertical: 4 },
  intakeNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: Radius.md, backgroundColor: Colors.warningTint },
  intakeText: { flex: 1, fontFamily: Fonts.regular, fontSize: 12, color: '#92400e', lineHeight: 17 },
});
