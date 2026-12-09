import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SlotPicker } from '@/components/consult/slot-picker';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Shadow, Space, Type } from '@/constants/theme';
import { consult, errorStatus, friendlyError } from '@/lib/consult/api';
import { changeTimeRules, movableSlots, SLOT_GONE } from '@/lib/consult/changeTime';
import { slotsBefore } from '@/lib/consult/freeFollowUp';
import { formatIstDateTime, serverNow } from '@/lib/consult/time';
import type { BookingView, SelfReschedule, Slot } from '@/lib/consult/types';
import { hapticNotify, NotificationFeedbackType } from '@/lib/haptics';

interface Props {
  visible: boolean;
  booking: BookingView & { selfReschedule: SelfReschedule };
  onClose: () => void;
  onChanged: (b: BookingView) => void;
  /** The booking can no longer move (cutoff passed, limit reached, changed elsewhere): reload it and show why. */
  onStale: (message: string) => void;
}

/** Answers that mean the picked time itself is gone or too soon now: pick again from fresh times. */
function slotProblem(status: number | undefined, message: string): boolean {
  return (status === 409 && message === SLOT_GONE) || status === 404 || status === 400;
}

/** Pick another free time with the same doctor. Free; the rules come from the booking. */
export function ChangeTimeSheet(props: Props) {
  const insets = useSafeAreaInsets();
  // Kept here so Android back can't close the sheet while a move is being sent.
  const [busy, setBusy] = useState(false);
  return (
    <Modal visible={props.visible} animationType="slide" transparent onRequestClose={() => {
        if (!busy) props.onClose();
      }}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Space[6]) }]} testID="change-time-sheet">
          {/* Mounted only while open, so every opening starts clean: no old error, choice or list. */}
          {props.visible ? <Body {...props} busy={busy} setBusy={setBusy} /> : null}
        </View>
      </View>
    </Modal>
  );
}

function Body({ booking, onClose, onChanged, onStale, busy, setBusy }: Props & { busy: boolean; setBusy: (b: boolean) => void }) {
  const [picked, setPicked] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dr = `Dr. ${booking.doctorName}`;

  const lead = booking.selfReschedule.minLeadMinutes;
  const query = useQuery({
    queryKey: ['consult', 'change-time-slots', booking.consultationId],
    queryFn: () => consult.slots(booking.doctorId),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  // A free follow-up stays inside its free window (the server refuses later times).
  const slots: Slot[] | null = query.data ? slotsBefore(movableSlots(query.data, booking.startsAt, serverNow(), lead), booking.followUpUntil) : null;
  const loadError = query.error ? friendlyError(query.error, 'We could not load free times.') : null;

  async function confirm() {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const moved = await consult.changeTime(booking.consultationId, picked.id);
      hapticNotify(NotificationFeedbackType.Success);
      onChanged(moved);
    } catch (e) {
      hapticNotify(NotificationFeedbackType.Error);
      const message = friendlyError(e, 'We could not change the time.');
      const status = errorStatus(e);
      if (slotProblem(status, message)) {
        // Someone took that time first, or it is now too soon: show fresh times and keep the sheet open.
        setPicked(null);
        void query.refetch();
      } else if (status === 409) {
        // Not about this slot: the booking itself can't move now. The screen reloads and shows why.
        onStale(message);
        return;
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">Change the time</Text>
        <Pressable onPress={onClose} disabled={busy} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
          <Text style={styles.close}>✕</Text>
        </Pressable>
      </View>
      <Text style={styles.body}>
        Now: {formatIstDateTime(booking.startsAt)} with {dr}. {changeTimeRules(booking.selfReschedule)}
      </Text>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {loadError ? (
          <View style={styles.loadError}>
            <Notice tone="error">{loadError}</Notice>
            <ActionButton label="Try again" variant="soft" onPress={() => void query.refetch()} />
          </View>
        ) : slots === null ? (
          <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading free times" />
        ) : slots.length === 0 ? (
          <Notice>{dr} has no other free times right now. Please check again later.</Notice>
        ) : (
          <SlotPicker slots={slots} selectedId={picked?.id ?? null} onSelect={setPicked} />
        )}
      </ScrollView>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Text style={styles.small}>
        Nothing more to pay. If you cancel later, the refund counts from the earliest time this booking had, so changing the time never raises it.
      </Text>
      <ActionButton
        label={picked ? `Move to ${formatIstDateTime(picked.startsAt)}` : 'Pick a new time'}
        busyLabel="Moving..."
        busy={busy}
        disabled={!picked}
        onPress={() => void confirm()}
      />
      <Pressable style={styles.secondary} disabled={busy} onPress={onClose} accessibilityRole="button" accessibilityLabel="Keep my time">
        <Text style={styles.secondaryText}>Keep my time</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(31,26,43,0.4)' },
  sheet: { maxHeight: '90%', gap: Space[3], padding: Space[6], borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl, backgroundColor: Colors.surface, ...Shadow.raised },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Space[3] },
  title: { ...Type.titleSm, color: Colors.ink, flex: 1 },
  close: { fontSize: 18, color: Colors.inkMuted, padding: 4 },
  body: { ...Type.body, color: Colors.ink },
  small: { ...Type.small, color: Colors.inkMuted },
  scroll: { flexGrow: 0 },
  loadError: { gap: Space[2] },
  scrollContent: { paddingVertical: Space[1] },
  secondary: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  secondaryText: { ...Type.bodyStrong, color: Colors.ink },
});
