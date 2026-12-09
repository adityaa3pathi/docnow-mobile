import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge } from '@/components/consult/badge';
import { BookedForYouBadge } from '@/components/consult/family-access';
import { Colors, Radius } from '@/constants/theme';
import { canChangeTime } from '@/lib/consult/changeTime';
import { formatPaise } from '@/lib/consult/format';
import { bookingTotalPaise } from '@/lib/consult/price';
import { statusInfo } from '@/lib/consult/status';
import { formatIstDateTime } from '@/lib/consult/time';
import type { BookingView } from '@/lib/consult/types';

const REFUND_SHORT = { PENDING: 'Refund on its way', PROCESSED: 'Refund sent', FAILED: 'Refund with our team' } as const;

export function BookingCard({ booking, holdLive }: { booking: BookingView; holdLive?: boolean }) {
  const info = statusInfo(booking.status);
  const refund = booking.refundPaise > 0 ? `${formatPaise(booking.refundPaise)} ${booking.refundStatus ? REFUND_SHORT[booking.refundStatus] : 'refund being prepared'}` : null;
  const forYou = !!booking.isBookedForYou;
  const pending = booking.familyAccess === 'pending';
  const label = `${booking.doctorName}, ${booking.specialty}, ${info.label}, ${formatIstDateTime(booking.startsAt)}, for ${booking.patientName}${forYou ? ', booked for you' : ''}${booking.isFollowUp ? ', free follow-up' : ''}${refund ? `, ${refund}` : ''}`;
  // A second button under the card's, not inside it (nested buttons confuse screen readers).
  const canChange = canChangeTime(booking);
  const open = (change: boolean) =>
    router.push({ pathname: '/consult/booking/[id]', params: change ? { id: booking.consultationId, change: '1' } : { id: booking.consultationId } });
  return (
    <View style={styles.card}>
      <Pressable style={styles.main} onPress={() => open(false)} accessibilityRole="button" accessibilityLabel={label}>
        <View style={styles.top}>
          <View style={styles.topText}>
            <Text style={styles.name} numberOfLines={1}>{booking.doctorName}</Text>
            <Text style={styles.muted}>{booking.specialty}{booking.isFollowUp ? ' · Free follow-up' : ''}</Text>
          </View>
          <Badge tone={info.tone}>{info.label}</Badge>
        </View>
        <Text style={styles.when}>{formatIstDateTime(booking.startsAt)}</Text>
        {forYou ? (
          <BookedForYouBadge booking={booking} />
        ) : (
          <Text style={styles.small}>For {booking.patientName} · {formatPaise(bookingTotalPaise(booking))}</Text>
        )}
        {refund ? <Text style={styles.refund}>{refund}</Text> : null}
        {holdLive ? <Text style={styles.cta}>Continue to pay</Text> : null}
        {pending ? <Text style={styles.cta}>Confirm it&apos;s you to join ›</Text> : null}
      </Pressable>
      {canChange ? (
        <Pressable
          style={styles.change}
          onPress={() => open(true)}
          accessibilityRole="button"
          accessibilityLabel={`Change time, ${booking.doctorName}, ${formatIstDateTime(booking.startsAt)}`}
          testID={`change-time-${booking.consultationId}`}>
          <Text style={styles.changeText}>Change time</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.muted, backgroundColor: Colors.background },
  main: { gap: 4, padding: 14, borderRadius: Radius.xl },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  topText: { flex: 1 },
  name: { fontWeight: '700', fontSize: 16, color: Colors.foreground },
  muted: { color: Colors.mutedForeground },
  when: { marginTop: 4, fontWeight: '600', color: Colors.foreground },
  small: { fontSize: 12, color: Colors.mutedForeground },
  refund: { fontSize: 12, fontWeight: '600', color: Colors.primary },
  cta: { marginTop: 6, fontWeight: '700', color: Colors.primary },
  change: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: Colors.muted },
  changeText: { fontWeight: '700', color: Colors.primary },
});
