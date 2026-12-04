import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ReviewList, Stars, useReviewPages } from '@/components/consult/reviews';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { doctor } from '@/lib/consult/api';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

/** The doctor's own reviews, read-only (P11): no patient names, and nothing here can change them. */
export default function DoctorReviewsScreen() {
  const reviews = useReviewPages(['doctor', 'reviews'], doctor.reviews);
  // Every page carries the average (even below the 3 reviews the public profile needs); the newest
  // page matches the count the list pages against.
  const summary = reviews.query.data?.pages.at(-1);
  const { query } = reviews;
  const pull = usePullRefresh(() => query.refetch());

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
      <Text style={styles.intro}>What patients said after their consultation. Reviews are anonymous and cannot be edited or removed from here.</Text>
      {summary && summary.total > 0 && summary.average !== null ? (
        <View
          style={styles.card}
          accessible
          accessibilityLabel={`Your rating ${summary.average.toFixed(1)} out of 5 from ${summary.total} ${summary.total === 1 ? 'review' : 'reviews'}`}
          testID="review-summary">
          <View style={styles.summaryRow}>
            <Text style={styles.average}>{summary.average.toFixed(1)}</Text>
            <View>
              <Stars value={summary.average} size={20} />
              <Text style={styles.muted}>{summary.total} {summary.total === 1 ? 'review' : 'reviews'}</Text>
            </View>
          </View>
          <Text style={styles.muted}>
            {summary.shownPublicly
              ? 'Patients see this rating on your profile.'
              : `Your rating shows on your profile once you have ${summary.minCountToShow} reviews.`}
          </Text>
        </View>
      ) : null}
      <View style={styles.card}>
        <ReviewList reviews={reviews} empty="No reviews yet. Patients can rate you for 48 hours after a consultation." />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.surfaceSubtle },
  content: { gap: Space[4], padding: Space[4] },
  intro: { ...Type.small, color: Colors.inkMuted },
  card: { gap: Space[2], paddingHorizontal: Space[4], paddingVertical: Space[3], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: Space[4] },
  average: { ...Type.titleLg, fontFamily: Fonts.bold, color: Colors.ink, fontVariant: ['tabular-nums'] },
  muted: { ...Type.small, color: Colors.inkMuted },
});
