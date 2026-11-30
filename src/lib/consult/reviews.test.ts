import { describe, expect, it } from 'vitest';

import { nextReviewPage, ratingA11y, REVIEW_TEXT_MAX, reviewA11y, reviewBody, reviewDateLabel, starFills, starLabel, withDr } from './reviews';
import type { PublicReview } from './types';

const review = (over: Partial<PublicReview> = {}): PublicReview => ({
  id: 'r1', rating: 4, text: 'Kind and clear', createdOn: '2026-11-24', editedByDocNow: false, reply: null, ...over,
});

describe('reviews', () => {
  it('fills whole and half stars from the average', () => {
    expect(starFills(3.6)).toEqual([1, 1, 1, 0.5, 0]);
    expect(starFills(4.8)).toEqual([1, 1, 1, 1, 1]);
    expect(starFills(1)).toEqual([1, 0, 0, 0, 0]);
    expect(starFills(2.2)).toEqual([1, 1, 0, 0, 0]);
  });

  it('shows only the day, read as the Indian day the server sent', () => {
    expect(reviewDateLabel('2026-11-24')).toBe('24 Nov 2026');
    expect(reviewDateLabel('not a day')).toBe('not a day');
  });

  it('names ratings and stars for screen readers', () => {
    expect(ratingA11y({ average: 4.25, count: 12 })).toBe('Rated 4.3 out of 5 from 12 reviews');
    expect(ratingA11y({ average: 5, count: 1 })).toBe('Rated 5.0 out of 5 from 1 review');
    expect(starLabel(1)).toBe('1 star: Poor');
    expect(starLabel(4)).toBe('4 stars: Good');
    expect(reviewA11y(review({ editedByDocNow: true, reply: { text: 'Thank you', at: null } }))).toBe(
      '4 out of 5. Verified patient. 24 Nov 2026. Kind and clear. Edited by DocNow to remove personal details. Reply from DocNow: Thank you',
    );
    expect(reviewA11y(review({ text: null }), 'Your review')).toBe('4 out of 5. Your review. 24 Nov 2026');
  });

  it('asks for stars first, trims the words and leaves blank words out', () => {
    expect(reviewBody(0, 'Great')).toEqual({ error: 'Choose 1 to 5 stars' });
    expect(reviewBody(6, '')).toEqual({ error: 'Choose 1 to 5 stars' });
    expect(reviewBody(4, '  Kind and clear  ')).toEqual({ body: { rating: 4, text: 'Kind and clear' } });
    expect(reviewBody(5, '   ')).toEqual({ body: { rating: 5 } });
    expect(reviewBody(5, 'x'.repeat(REVIEW_TEXT_MAX + 1))).toEqual({ error: 'Keep it under 1000 characters' });
  });

  it('pages until everything is loaded, and stops on an empty page', () => {
    expect(nextReviewPage({ items: [1, 2], total: 5, page: 1, pageSize: 2 }, 2)).toBe(2);
    expect(nextReviewPage({ items: [5], total: 5, page: 3, pageSize: 2 }, 5)).toBeUndefined();
    // A review added between pages repeats one: the page count still ends it.
    expect(nextReviewPage({ items: [3, 4], total: 4, page: 2, pageSize: 2 }, 3)).toBeUndefined();
    expect(nextReviewPage({ items: [], total: 9, page: 4, pageSize: 2 }, 6)).toBeUndefined();
  });

  it('adds the title only when the name lacks it', () => {
    expect(withDr('Meera Rao')).toBe('Dr. Meera Rao');
    expect(withDr('Dr. Meera Rao')).toBe('Dr. Meera Rao');
    expect(withDr('Dr Meera')).toBe('Dr Meera');
    expect(withDr('Dr.Meera Rao')).toBe('Dr.Meera Rao');
    expect(withDr('Drishti Shah')).toBe('Dr. Drishti Shah');
  });
});
