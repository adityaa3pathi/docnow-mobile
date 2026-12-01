/**
 * P11 reviews, the parts with no screen: star fill, labels, the request body and paging. The author is
 * never named on public lists ("Verified patient"); DocNow's own words only ever appear as a reply.
 */
import type { ReviewBody } from './api';
import type { PublicReview, RatingSummary } from './types';

/** Same cap as the server's schema and the website's text box. */
export const REVIEW_TEXT_MAX = 1000;
export const RATING_LABELS = ['', 'Poor', 'Below average', 'Okay', 'Good', 'Excellent'] as const;

/** "24 Nov 2026" from the server's YYYY-MM-DD day (already Indian time, so read it as UTC). */
const dayLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export function reviewDateLabel(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : dayLabel.format(d);
}

/** How full each of the 5 stars is: whole and half stars, rounded to the nearest half. */
export function starFills(value: number): number[] {
  return [1, 2, 3, 4, 5].map((n) => Math.max(0, Math.min(1, Math.round((value - n + 1) * 2) / 2)));
}

/** "Rated 4.3 out of 5 from 12 reviews": what a screen reader says for a rating badge. */
export function ratingA11y(rating: RatingSummary): string {
  return `Rated ${rating.average.toFixed(1)} out of 5 from ${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}`;
}

/** "4 stars: Good". */
export function starLabel(n: number): string {
  return `${n} ${n === 1 ? 'star' : 'stars'}: ${RATING_LABELS[n] ?? ''}`;
}

/** The request body, or the reason it cannot be sent yet. Blank words are left out, not sent empty. */
export function reviewBody(rating: number, text: string): { body: ReviewBody } | { error: string } {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Choose 1 to 5 stars' };
  const words = text.trim();
  if (words.length > REVIEW_TEXT_MAX) return { error: `Keep it under ${REVIEW_TEXT_MAX} characters` };
  return { body: words ? { rating, text: words } : { rating } };
}

/** One screen reader line per review: stars, who, when, words, and any DocNow note or reply. */
export function reviewA11y(review: PublicReview, author = 'Verified patient'): string {
  return [
    `${review.rating} out of 5`,
    author,
    reviewDateLabel(review.createdOn),
    review.text ?? '',
    review.editedByDocNow ? 'Edited by DocNow to remove personal details' : '',
    review.reply ? `Reply from DocNow: ${review.reply.text}` : '',
  ].filter(Boolean).join('. ');
}

/** The next page to ask for, or undefined at the end. An empty page always ends it, so a shrinking list never loops. */
export function nextReviewPage(last: { items: unknown[]; total: number; page: number; pageSize: number }, loaded: number): number | undefined {
  if (last.items.length === 0) return undefined;
  if (loaded >= last.total) return undefined;
  if (last.page * last.pageSize >= last.total) return undefined;
  return last.page + 1;
}

/** "Dr. Meera" from the booking's bare name; a name that already has the title ("Dr Meera", "Dr.Meera") keeps it, "Drishti" does not. */
export function withDr(name: string): string {
  return /^dr(\.|\s)/i.test(name) ? name : `Dr. ${name}`;
}
