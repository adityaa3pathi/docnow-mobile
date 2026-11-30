import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { OwnReviewView, ReviewForm } from '@/components/consult/reviews';
import { Colors, Radius, Space, Type } from '@/constants/theme';
import { consult } from '@/lib/consult/api';
import { withDr } from '@/lib/consult/reviews';
import { formatIstDateTime } from '@/lib/consult/time';
import type { BookingReviewState, OwnReview } from '@/lib/consult/types';

interface Props {
  bookingId: string;
  /** The booking's bare name; the card adds "Dr.". */
  doctorName: string;
  state: BookingReviewState;
  /** The server's answer, so the booking can be read again. */
  onReviewed?: (review: OwnReview) => void;
  /** Where the card sits, so a "rate now" link can scroll to it. */
  onLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * "Rate your doctor" on the booking (P11): open for 48 hours after the consultation ends, once, for the
 * booker or the family member who accepted. Afterwards the card shows the review as it was sent.
 */
export function RateDoctorCard({ bookingId, doctorName, state, onReviewed, onLayout }: Props) {
  const [written, setWritten] = useState<OwnReview | null>(null);
  const review = written ?? state.review;
  if (!review && !state.canReview) return null;
  const dr = withDr(doctorName);

  return (
    <View style={styles.card} onLayout={onLayout} testID="rate-doctor-card">
      {review ? (
        <>
          <Text style={styles.title} accessibilityRole="header">Thanks for rating {dr}</Text>
          <OwnReviewView review={review} />
        </>
      ) : (
        <>
          <Text style={styles.title} accessibilityRole="header">How was your consultation with {dr}?</Text>
          <Text style={styles.body}>
            Your rating helps other patients choose.
            {state.closesAt ? ` You can rate until ${formatIstDateTime(state.closesAt)}.` : ''} A review cannot be changed once sent.
          </Text>
          <ReviewForm
            submitLabel="Send review"
            placeholder="What went well, and what could be better?"
            onSubmit={async (body) => {
              const saved = await consult.review(bookingId, body);
              setWritten(saved);
              onReviewed?.(saved);
            }}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Space[2], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
});
