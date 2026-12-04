import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { OwnReviewView, ReviewForm } from '@/components/consult/reviews';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Space, Type } from '@/constants/theme';
import { consult, friendlyError, type ReviewBody } from '@/lib/consult/api';
import { gated } from '@/components/feature-gate';

const KEY = ['consult', 'app-review'];

/** Profile › Rate DocNow (P11): one review of the app per account, which its author can change. */
function RateDocNowScreen() {
  const queryClient = useQueryClient();
  const mine = useQuery({ queryKey: KEY, queryFn: consult.myAppReview });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  if (mine.isLoading) return <LoadingBlock variant="screen" label="Loading your review" />;
  // A failed background re-read keeps the screen (and any words being typed); only a first read failure replaces it.
  if (!mine.data) {
    return (
      <View style={styles.pad}>
        <ErrorState message={friendlyError(mine.error)} onRetry={() => void mine.refetch()} />
      </View>
    );
  }
  const review = mine.data.review;

  const save = async (body: ReviewBody) => {
    const res = await consult.saveAppReview(body);
    queryClient.setQueryData(KEY, res);
    setEditing(false);
    setSaved(true);
  };

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text style={styles.intro}>How has DocNow been for you? Your review is shown publicly without your name.</Text>
      {saved ? <Notice tone="success">Thanks, your review is saved.</Notice> : null}
      <View style={styles.card}>
        {review && !editing ? (
          <>
            <OwnReviewView review={review} />
            {/* A review DocNow removed stays closed; a hidden one can be changed but stays hidden. */}
            {review.status !== 'DELETED' ? (
              <ActionButton label="Change my review" variant="soft" onPress={() => { setEditing(true); setSaved(false); }} />
            ) : null}
          </>
        ) : (
          <ReviewForm
            initial={review ?? undefined}
            submitLabel={review ? 'Save changes' : 'Send review'}
            placeholder="What do you like, and what should we improve?"
            onSubmit={save}
            onCancel={review ? () => setEditing(false) : undefined}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.surfaceSubtle },
  pad: { flex: 1, padding: Space[4], backgroundColor: Colors.surfaceSubtle },
  content: { gap: Space[4], padding: Space[4] },
  intro: { ...Type.small, color: Colors.inkMuted },
  card: { gap: Space[3], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
});

// Dark launch: off for this person, the screen is not mounted and a link lands on Not available.
export default gated('consult', RateDocNowScreen);
