/**
 * P11 reviews: stars, the star picker, the review form, and a paged review list. The author is never
 * named on public lists ("Verified patient"), and DocNow's own words only ever appear as a reply.
 */
import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { ErrorState } from '@/components/consult/states';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { friendlyError, type ReviewBody } from '@/lib/consult/api';
import { mergePages } from '@/lib/consult/doctorConsultations';
import { nextReviewPage, RATING_LABELS, ratingA11y, REVIEW_TEXT_MAX, reviewA11y, reviewBody, reviewDateLabel, starFills, starLabel } from '@/lib/consult/reviews';
import type { OwnReview, PublicReview, RatingSummary } from '@/lib/consult/types';

const STAR_ON = Colors.amber;
const STAR_OFF = Colors.borderStrong;

/** Read-only stars; fractions round to the nearest half, the number beside them says the rest. */
export function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const glyph = { fontFamily: Fonts.regular, fontSize: size, lineHeight: size * 1.2 };
  return (
    <View style={styles.stars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {starFills(value).map((fill, i) => (
        <View key={i} style={styles.star}>
          <Text style={[glyph, { color: STAR_OFF }]}>★</Text>
          {fill > 0 ? (
            <View style={[styles.starFill, { width: `${fill * 100}%` }]} testID="star-fill">
              <Text style={[glyph, { color: STAR_ON }]}>★</Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** "★ 4.3 (12 reviews)", or nothing while the doctor has fewer than 3. */
export function RatingBadge({ rating, compact, light }: { rating: RatingSummary | null | undefined; compact?: boolean; light?: boolean }) {
  if (!rating) return null;
  const count = compact ? `(${rating.count})` : `(${rating.count} ${rating.count === 1 ? 'review' : 'reviews'})`;
  return (
    <View style={styles.badge} accessible accessibilityRole="image" accessibilityLabel={ratingA11y(rating)} testID="rating-badge">
      <Text style={[styles.badgeStar, { color: STAR_ON }]}>★</Text>
      <Text style={[styles.badgeAvg, light && styles.light]}>{rating.average.toFixed(1)}</Text>
      <Text style={[styles.muted, light && styles.lightMuted]}>{count}</Text>
    </View>
  );
}

/** Five radio buttons drawn as stars; the word beside them says what the choice means. */
export function StarPicker({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <View style={styles.pickerRow}>
      <View style={styles.picker} accessibilityRole="radiogroup" accessibilityLabel="Your rating">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value === n;
          return (
            <Pressable
              key={n}
              onPress={() => onChange(n)}
              disabled={disabled}
              hitSlop={4}
              style={styles.pick}
              accessibilityRole="radio"
              accessibilityLabel={starLabel(n)}
              accessibilityState={{ checked: on, disabled: !!disabled }}
              aria-checked={on}
              testID={`star-${n}`}>
              <Text style={[styles.pickStar, { color: n <= value ? STAR_ON : STAR_OFF }]}>★</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.pickLabel} accessibilityLiveRegion="polite">{value ? RATING_LABELS[value] : ''}</Text>
    </View>
  );
}

/** Stars plus optional words. `initial` fills it for an edit. */
export function ReviewForm({ initial, submitLabel, placeholder, onSubmit, onCancel }: {
  initial?: { rating: number; text: string | null };
  submitLabel: string;
  placeholder: string;
  onSubmit: (body: ReviewBody) => Promise<void>;
  onCancel?: () => void;
}) {
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [text, setText] = useState(initial?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const checked = reviewBody(rating, text);
    if ('error' in checked) return setError(checked.error);
    setBusy(true);
    setError(null);
    try {
      await onSubmit(checked.body);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      <StarPicker value={rating} onChange={(n) => { setRating(n); setError(null); }} disabled={busy} />
      <View style={styles.field}>
        <Text style={styles.label}>Tell others more <Text style={styles.muted}>(optional)</Text></Text>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={Colors.inkSubtle}
          maxLength={REVIEW_TEXT_MAX}
          multiline
          textAlignVertical="top"
          editable={!busy}
          accessibilityLabel="Tell others more, optional"
          testID="review-text"
        />
        <Text style={styles.hint}>Shown publicly without your name. Please leave out phone numbers and other personal details.</Text>
      </View>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <View style={styles.actions}>
        <ActionButton label={submitLabel} busyLabel="Saving..." busy={busy} onPress={() => void submit()} />
        {onCancel ? <ActionButton label="Cancel" variant="soft" disabled={busy} onPress={onCancel} /> : null}
      </View>
    </View>
  );
}

/** One review as anyone sees it. */
export function ReviewItem({ review, author = 'Verified patient', last }: { review: PublicReview; author?: string; last?: boolean }) {
  return (
    <View style={[styles.item, !last && styles.itemDivided]} accessible accessibilityLabel={reviewA11y(review, author)} testID={`review-${review.id}`}>
      <View style={styles.itemHead}>
        <Stars value={review.rating} />
        <Text style={styles.author}>{author}</Text>
        <Text style={styles.muted}>{reviewDateLabel(review.createdOn)}</Text>
      </View>
      {review.text ? <Text style={styles.text}>{review.text}</Text> : null}
      {review.editedByDocNow ? <Text style={styles.edited}>Edited by DocNow to remove personal details</Text> : null}
      {review.reply ? (
        <View style={styles.reply}>
          <Text style={styles.replyHead}>Reply from DocNow</Text>
          <Text style={styles.text}>{review.reply.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The author's own review, with a note if DocNow took it down. */
export function OwnReviewView({ review }: { review: OwnReview }) {
  return (
    <View>
      <ReviewItem review={review} author="Your review" last />
      {review.status === 'HIDDEN' ? <Text style={styles.muted}>DocNow is not showing this review publicly right now.</Text> : null}
      {review.status === 'DELETED' ? <Text style={styles.muted}>DocNow removed this review.</Text> : null}
    </View>
  );
}

type Page = { items: PublicReview[]; total: number; page: number; pageSize: number };

/** Paged reviews from any review endpoint. Pages are merged by id, so a review added between pages never shows twice. */
export function useReviewPages<P extends Page>(queryKey: QueryKey, load: (page: number) => Promise<P>, enabled = true) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, all) => nextReviewPage(last, mergePages(all).length),
    enabled,
  });
  const items = mergePages(query.data?.pages ?? []);
  const total = query.data?.pages.at(-1)?.total ?? 0;
  return { query, items, total, first: query.data?.pages[0] };
}

/** The list for useReviewPages(): loading, error with retry, empty text, and "Show more reviews". */
export function ReviewList({ reviews, empty }: { reviews: ReturnType<typeof useReviewPages>; empty: string }) {
  const { query, items, total } = reviews;
  if (query.isLoading) return <Text style={styles.muted}>Loading reviews...</Text>;
  if (query.error && items.length === 0) {
    return <ErrorState message={friendlyError(query.error, 'Reviews could not be loaded.')} onRetry={() => void query.refetch()} />;
  }
  if (items.length === 0) return <Text style={styles.muted}>{empty}</Text>;
  return (
    <View testID="review-list">
      {items.map((r, i) => <ReviewItem key={r.id} review={r} last={i === items.length - 1} />)}
      {query.isRefetchError ? <Notice tone="error">{friendlyError(query.error, 'Reviews could not be refreshed.')}</Notice> : null}
      {query.isFetchNextPageError ? <Notice tone="error">{friendlyError(query.error, 'More reviews could not be loaded.')}</Notice> : null}
      {query.hasNextPage ? (
        <ActionButton
          label={`Show more reviews (${Math.max(0, total - items.length)})`}
          busyLabel="Loading..."
          variant="soft"
          busy={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: 'row', gap: 1 },
  star: { position: 'relative' },
  starFill: { position: 'absolute', top: 0, left: 0, bottom: 0, overflow: 'hidden' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgeStar: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20 },
  badgeAvg: { ...Type.small, fontFamily: Fonts.bold, color: Colors.ink, fontVariant: ['tabular-nums'] },
  light: { color: Colors.onPrimary },
  lightMuted: { color: Colors.primarySoft },
  muted: { ...Type.small, color: Colors.inkMuted },
  pickerRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space[3] },
  picker: { flexDirection: 'row' },
  pick: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pickStar: { fontFamily: Fonts.regular, fontSize: 32, lineHeight: 38 },
  pickLabel: { ...Type.bodyStrong, color: Colors.ink, minWidth: 96 },
  form: { gap: Space[3] },
  field: { gap: Space[1] },
  label: { ...Type.bodyStrong, color: Colors.ink },
  input: { ...Type.body, minHeight: 96, padding: Space[3], borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, color: Colors.ink },
  hint: { ...Type.caption, color: Colors.inkMuted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Space[2] },
  item: { gap: Space[2], paddingVertical: Space[3] },
  itemDivided: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  itemHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: Space[3], rowGap: Space[1] },
  author: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.ink },
  text: { ...Type.small, color: Colors.ink },
  edited: { ...Type.caption, fontStyle: 'italic', color: Colors.inkMuted },
  reply: { gap: 2, paddingHorizontal: Space[3], paddingVertical: Space[2], borderLeftWidth: 4, borderLeftColor: Colors.primary, borderRadius: Radius.md, backgroundColor: Colors.surfaceSubtle },
  replyHead: { ...Type.caption, fontFamily: Fonts.semibold, color: Colors.primary },
});
