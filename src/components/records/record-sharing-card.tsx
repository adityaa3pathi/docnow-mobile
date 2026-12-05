import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type } from '@/constants/theme';
import { consult, friendlyError } from '@/lib/consult/api';
import { recordShareText } from '@/lib/consult/consent';
import { sharingEnded, sharingStatus } from '@/lib/consult/records';
import { formatIstDateTime } from '@/lib/consult/time';
import type { RecordSharing } from '@/lib/consult/types';

interface Props {
  bookingId: string;
  doctorName: string;
  patientName: string;
  /** Family bookings: whose record, in the consent wording. Left out for the account holder ("my"). */
  forName?: string;
  sharing: RecordSharing;
  /** The server's answer after a switch, so the booking query can hold it. */
  onChanged?: (sharing: RecordSharing) => void;
}

/**
 * "Let the doctor see the health record" on one booking: on or off, until when, and when the doctor
 * last opened it. Switching on shows the same wording as Review and pay; switching off is immediate.
 */
export function RecordSharingCard({ bookingId, doctorName, patientName, forName, sharing: initial, onChanged }: Props) {
  const [sharing, setSharing] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sharing.shared && !sharing.canShare) return null;

  async function set(share: boolean) {
    setBusy(true);
    setError(null);
    try {
      const next = await consult.setRecordSharing(bookingId, share);
      setSharing(next);
      onChanged?.(next);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const ended = sharingEnded(sharing);
  const title = ended ? 'Health record sharing ended' : sharing.shared ? 'Health record shared with the doctor' : 'Health record not shared';

  return (
    <View style={styles.card} testID="record-sharing-card" accessibilityLabel="Health record sharing">
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      <Text style={styles.body} testID="record-sharing-status">{sharingStatus(sharing, doctorName, patientName)}</Text>
      {sharing.lastViewedAt ? <Text style={styles.small}>Last opened by the doctor {formatIstDateTime(sharing.lastViewedAt)}</Text> : null}
      {sharing.shared && !ended ? (
        <ActionButton label="Stop sharing" busyLabel="Stopping..." variant="soft" busy={busy} onPress={() => void set(false)} />
      ) : sharing.canShare ? (
        // Not shared, or a lapsed share on a booking that can be shared again.
        <View style={styles.offer}>
          <Text style={styles.body}>{recordShareText(doctorName, forName)}</Text>
          <ActionButton label="I agree, share it" busyLabel="Sharing..." busy={busy} onPress={() => void set(true)} />
        </View>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  small: { ...Type.caption, color: Colors.inkMuted },
  offer: { gap: 8, padding: 12, borderRadius: Radius.md, backgroundColor: Colors.cardMuted },
});
