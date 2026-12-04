import { StyleSheet, Text, View } from 'react-native';

import { ChevronRight } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Badge } from '@/components/consult/badge';
import { BookedForYouBadge } from '@/components/consult/family-access';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { canChangeTime } from '@/lib/consult/changeTime';
import { formatPaise } from '@/lib/consult/format';
import { bookingTotalPaise } from '@/lib/consult/price';
import { statusInfo } from '@/lib/consult/status';
import { formatIstDateTime } from '@/lib/consult/time';
import type { BookingView } from '@/lib/consult/types';
import { pushOnce } from '@/lib/navigation';

const REFUND_SHORT = { PENDING: 'Refund on its way', PROCESSED: 'Refund sent', FAILED: 'Refund with our team' } as const;

export function BookingCard({ booking, holdLive }: { booking: BookingView; holdLive?: boolean }) {
  const info = statusInfo(booking.status);
  const refund = booking.refundPaise > 0 ? `${formatPaise(booking.refundPaise)} ${booking.refundStatus ? REFUND_SHORT[booking.refundStatus] : 'refund being prepared'}` : null;
  const forYou = !!booking.isBookedForYou;
  const pending = booking.familyAccess === 'pending';
  const label = `${booking.doctorName}, ${booking.specialty}, ${info.label}, ${formatIstDateTime(booking.startsAt)}, for ${booking.patientName}${forYou ? ', booked for you' : ''}${refund ? `, ${refund}` : ''}`;
  // A second button under the card's, not inside it (nested buttons confuse screen readers).
  const canChange = canChangeTime(booking);
  const open = (change: boolean) =>
    pushOnce({ pathname: '/consult/booking/[id]', params: change ? { id: booking.consultationId, change: '1' } : { id: booking.consultationId } });
  return (
    <View style={styles.card}>
      <Pressable style={styles.main} onPress={() => open(false)} accessibilityRole="button" accessibilityLabel={label}>
        <View style={styles.top}>
          <View style={styles.topText}>
            <Text style={styles.name} numberOfLines={1}>{booking.doctorName}</Text>
            <Text style={styles.muted}>{booking.specialty}</Text>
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
        {pending ? (
          <View style={styles.ctaRow}>
            <Text style={styles.ctaText}>Confirm it&apos;s you to join</Text>
            <ChevronRight size={16} color={Colors.primary} />
          </View>
        ) : null}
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
  name: { fontFamily: Fonts.bold, fontSize: 16, color: Colors.foreground },
  muted: { color: Colors.mutedForeground },
  when: { marginTop: 4, fontFamily: Fonts.semibold, color: Colors.foreground },
  small: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.mutedForeground },
  refund: { fontSize: 12, fontFamily: Fonts.semibold, color: Colors.primary },
  cta: { marginTop: 6, fontFamily: Fonts.bold, color: Colors.primary },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 6 },
  ctaText: { fontFamily: Fonts.bold, color: Colors.primary },
  change: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: Colors.muted },
  changeText: { fontFamily: Fonts.bold, color: Colors.primary },
});
