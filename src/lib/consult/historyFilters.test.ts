import { describe, expect, it } from 'vitest';

import { badRange, historyParams, isFiltered, NO_FILTERS, presetRange } from './historyFilters';

// 2026-11-29 20:00 IST (14:30 UTC).
const NOW = Date.parse('2026-11-29T14:30:00Z');

describe('consultation history filters', () => {
    it('turns quick ranges into Indian calendar days, today included', () => {
        expect(presetRange('last7', NOW)).toEqual({ from: '2026-11-23', to: '2026-11-29' });
        expect(presetRange('next30', NOW)).toEqual({ from: '2026-11-29', to: '2026-12-28' });
        expect(presetRange('any', NOW)).toEqual({ from: '', to: '' });
    });

    it('uses the Indian day even late at night in UTC terms', () => {
        // 2026-11-29 23:30 UTC is already 30 Nov in India.
        expect(presetRange('last7', Date.parse('2026-11-29T23:30:00Z')).to).toBe('2026-11-30');
    });

    it('sends only what is set, trimmed', () => {
        expect(historyParams({ q: '  asha ', from: '', to: '2026-11-29' })).toEqual({ q: 'asha', to: '2026-11-29' });
        expect(historyParams(NO_FILTERS)).toEqual({});
    });

    it('spots an upside-down range and an active search', () => {
        expect(badRange({ from: '2026-11-30', to: '2026-11-01' })).toBe(true);
        expect(badRange({ from: '2026-11-01', to: '' })).toBe(false);
        expect(isFiltered(NO_FILTERS)).toBe(false);
        expect(isFiltered({ ...NO_FILTERS, q: ' ' })).toBe(false);
        expect(isFiltered({ ...NO_FILTERS, from: '2026-11-01' })).toBe(true);
    });
});
