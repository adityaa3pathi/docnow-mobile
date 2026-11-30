import { useMutation, useQueryClient } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/doctor/ui';
import { Colors, Radius, Type } from '@/constants/theme';
import { DOCTOR_ME_KEY } from '@/hooks/use-doctor-me';
import { doctor as doctorApi, friendlyError } from '@/lib/consult/api';
import { changeDiff, lastDecision, pendingChange, withChange, type DiffRow } from '@/lib/consult/changes';
import { formatIstDateTime } from '@/lib/consult/time';
import type { DoctorChangeKind, DoctorMe } from '@/lib/consult/types';

const LIVE_NOTE: Record<DoctorChangeKind, string> = {
  AVAILABILITY: 'Patients can still book your current hours until then.',
  PROFILE: 'Patients still see your current details until then.',
};

/** Before and after, one block per field. Changed fields are marked and the old value struck through. */
export function ChangeDiff({ rows }: { rows: DiffRow[] }) {
  return (
    <View style={styles.diff}>
      {rows.map((r, i) => (
        <View
          key={r.label}
          style={[styles.diffRow, i > 0 && styles.diffDivider, r.changed && styles.diffChanged]}
          accessible
          accessibilityLabel={r.changed ? `${r.label}, changed. Now: ${r.before}. New: ${r.after}.` : `${r.label}: ${r.after}, no change.`}>
          <View style={styles.diffHead}>
            <Text style={styles.diffLabel}>{r.label}</Text>
            {r.changed ? <Text style={styles.changedTag}>Changed</Text> : null}
          </View>
          {r.changed ? (
            <>
              <Text style={styles.diffBefore}>Now: {r.before}</Text>
              <Text style={styles.diffAfter}>New: {r.after}</Text>
            </>
          ) : (
            <Text style={styles.diffSame}>{r.after}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

/**
 * What happened to the doctor's last change of this kind: waiting (with the before and after and a way
 * to take it back), or not approved (with the admin's reason). Shows nothing when there is no news.
 */
export function ChangeNotice({ me, kind }: { me: DoctorMe; kind: DoctorChangeKind }) {
  const queryClient = useQueryClient();
  const pending = pendingChange(me.changeRequests, kind);
  const decided = lastDecision(me.changeRequests, kind);

  const withdraw = useMutation({
    mutationFn: (id: string) => doctorApi.withdrawChange(id),
    // A read of /doctor/me still on its way would put the old version back over this answer.
    onMutate: () => queryClient.cancelQueries({ queryKey: DOCTOR_ME_KEY }),
    onSuccess: () => {
      queryClient.setQueryData<DoctorMe | null>(DOCTOR_ME_KEY, (old) =>
        old ? { ...old, changeRequests: withChange(old.changeRequests, kind, null) } : old);
    },
    // Usually a 409: an admin decided it first. Fresh data shows what happened instead of a dead button.
    onError: () => void queryClient.invalidateQueries({ queryKey: DOCTOR_ME_KEY }),
  });

  if (pending) {
    return (
      <View style={[styles.box, styles.waiting]} accessibilityLiveRegion="polite">
        <Text style={styles.waitingTitle} accessibilityRole="header">Waiting for approval</Text>
        <Text style={styles.body}>
          Sent {formatIstDateTime(pending.createdAt)}. A DocNow admin checks every change. {LIVE_NOTE[kind]}
        </Text>
        <ChangeDiff rows={changeDiff(kind, pending.previous, pending.payload)} />
        {withdraw.error ? <Text style={styles.error} accessibilityRole="alert">{friendlyError(withdraw.error)}</Text> : null}
        <ActionButton
          label="Take back this change"
          busyLabel="Taking back..."
          variant="soft"
          busy={withdraw.isPending}
          onPress={() => withdraw.mutate(pending.id)}
        />
      </View>
    );
  }
  if (decided?.status === 'REJECTED') {
    return (
      <View style={[styles.box, styles.rejected]} accessibilityLiveRegion="polite">
        <Text style={styles.rejectedTitle} accessibilityRole="header">Your last change was not approved</Text>
        {decided.reviewReason ? <Text style={styles.body}>Reason: {decided.reviewReason}</Text> : null}
        <Text style={styles.body}>Nothing changed for patients. This is what you asked for:</Text>
        <ChangeDiff rows={changeDiff(kind, decided.previous, decided.payload)} />
        <Text style={styles.body}>The form below shows what patients see now. Make your changes there and send them again.</Text>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 16, borderRadius: Radius.lg, borderWidth: 1 },
  waiting: { backgroundColor: Colors.warningSoft, borderColor: Colors.warningTint },
  rejected: { backgroundColor: Colors.dangerSoft, borderColor: Colors.destructiveTint },
  waitingTitle: { ...Type.bodyStrong, color: Colors.warningInk },
  rejectedTitle: { ...Type.bodyStrong, color: Colors.dangerInk },
  body: { ...Type.small, color: Colors.ink },
  error: { ...Type.small, color: Colors.dangerInk },
  diff: { borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  diffRow: { gap: 2, paddingHorizontal: 12, paddingVertical: 8 },
  diffDivider: { borderTopWidth: 1, borderTopColor: Colors.border },
  diffChanged: { backgroundColor: Colors.warningSoft },
  diffHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  diffLabel: { ...Type.bodyStrong, color: Colors.ink },
  changedTag: { ...Type.caption, color: Colors.warningInk, backgroundColor: Colors.warningTint, paddingHorizontal: 6, paddingVertical: 1, borderRadius: Radius.xs, overflow: 'hidden' },
  diffBefore: { ...Type.small, color: Colors.inkMuted, textDecorationLine: 'line-through' },
  diffAfter: { ...Type.small, fontFamily: Type.bodyStrong.fontFamily, color: Colors.ink },
  diffSame: { ...Type.small, color: Colors.inkMuted },
});
