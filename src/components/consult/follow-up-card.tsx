import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { Colors, Radius, Space, Type } from '@/constants/theme';
import { formatFollowUpDay, istToday, remindsBefore } from '@/lib/consult/followUp';
import { freeFollowUpRoute } from '@/lib/consult/freeFollowUp';
import { withDr } from '@/lib/consult/reviews';
import { formatIstDateTime } from '@/lib/consult/time';
import type { BookingFollowUp } from '@/lib/consult/types';

interface Props {
  followUp: BookingFollowUp;
  doctorId: string;
  /** The booking's bare name; the card adds "Dr.". */
  doctorName: string;
  patientId: string;
  /** The family member's own view: they see the follow-up, the booker books it. */
  canBook: boolean;
  /** Where the card sits, so the reminder link can scroll to it. */
  onLayout?: (e: LayoutChangeEvent) => void;
  /** The free follow-up is open: the button books that (no charge) by this IST day. */
  free?: { visitId: string; until: string; rebook?: boolean };
}

/**
 * The doctor's follow-up on a completed visit (P12): the day and what it is for, and "Book follow-up"
 * with the same doctor for the same person. Once the next visit is booked it links there instead.
 */
export function FollowUpCard({ followUp, doctorId, doctorName, patientId, canBook, onLayout, free }: Props) {
  const dr = withDr(doctorName);
  const past = !!followUp.on && followUp.on < istToday();
  const title = followUp.on
    ? `${past && !followUp.booked ? 'Follow-up was due on' : 'Follow-up on'} ${formatFollowUpDay(followUp.on)}`
    : followUp.days ? `Follow-up advised in ${followUp.days} days` : 'Follow-up advised';
  const booked = followUp.booked;
  return (
    <View style={styles.card} onLayout={onLayout} testID="follow-up-card">
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {followUp.note ? <Text style={styles.note}>{followUp.note}</Text> : null}
      {booked ? (
        <>
          <Text style={styles.body}>Booked for {formatIstDateTime(booked.startsAt)}.</Text>
          <Pressable
            style={styles.outline}
            onPress={() => router.push({ pathname: '/consult/booking/[id]', params: { id: booked.consultationId } })}
            accessibilityRole="button"
            accessibilityLabel="See the follow-up booking">
            <Text style={styles.outlineText}>See booking</Text>
          </Pressable>
        </>
      ) : canBook ? (
        <>
          <Text style={styles.body}>
            {dr} asked to see you again.{remindsBefore(followUp.on) ? ' We will remind you the day before.' : past ? ' You can still book it.' : ''}
          </Text>
          {free ? (
            <Text style={styles.free}>
              {free.rebook
                ? `${dr} missed your follow-up. You can book one more free follow-up by ${formatFollowUpDay(free.until)}.`
                : `Free if you book a time by ${formatFollowUpDay(free.until)}.`}
            </Text>
          ) : null}
          <Pressable
            style={styles.primary}
            onPress={() => router.push(free ? freeFollowUpRoute({ ...free, doctorId, patientId }) : { pathname: '/consult/doctor/[id]', params: { id: doctorId, patientId } })}
            accessibilityRole="button"
            accessibilityLabel={`Book a ${free ? 'free ' : ''}follow-up with ${dr}`}>
            <Text style={styles.primaryText}>{free ? 'Book free follow-up' : 'Book follow-up'}</Text>
          </Pressable>
        </>
      ) : (
        <Text style={styles.body}>Your family member who booked this visit can book the follow-up.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Space[2], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink },
  note: { ...Type.body, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  free: { ...Type.small, fontWeight: '700', color: Colors.ink },
  primary: { alignItems: 'center', padding: 14, borderRadius: Radius.xl, backgroundColor: Colors.primary },
  primaryText: { color: Colors.primaryForeground, fontWeight: '700' },
  outline: { alignItems: 'center', padding: 14, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.primary },
  outlineText: { color: Colors.primary, fontWeight: '700' },
});
