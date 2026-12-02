import { describe, expect, it } from 'vitest';

import { FOLLOW_UP_PRESETS, addDays, followUpError, followUpLine, formatFollowUpDay, presetDay, stepDay } from './followUp';

const range = { min: '2026-12-03', max: '2027-12-02' };

describe('follow-up text', () => {
    it('shows the calendar day as given, whatever the phone time zone', () => {
        expect(formatFollowUpDay('2026-12-10')).toBe('Thu, 10 Dec 2026');
        expect(formatFollowUpDay('not-a-day')).toBe('not-a-day');
    });

    it('prefers the day and note, falls back to old "in N days" notes, else nothing', () => {
        expect(followUpLine({ followUpOn: '2026-12-10', followUpNote: 'Repeat HbA1c', followUpDays: null })).toBe('Follow-up on Thu, 10 Dec 2026: Repeat HbA1c');
        expect(followUpLine({ followUpOn: '2026-12-10' })).toBe('Follow-up on Thu, 10 Dec 2026');
        expect(followUpLine({ followUpDays: 7 })).toBe('Follow-up advised in 7 days');
        expect(followUpLine({ followUpDays: null })).toBeNull();
        expect(followUpLine(null)).toBeNull();
    });
});

describe('picking a follow-up day', () => {
    it('counts quick picks from the visit day', () => {
        // min is the day after the visit (2 Dec), so "1 week" is 9 Dec.
        expect(presetDay(range, 7)).toBe('2026-12-09');
        expect(presetDay(range, 30)).toBe('2027-01-01');
        expect(FOLLOW_UP_PRESETS.map((p) => presetDay(range, p.days)).every((d) => d >= range.min && d <= range.max)).toBe(true);
    });

    it('keeps quick picks and steps inside the range', () => {
        expect(presetDay({ min: '2026-12-03', max: '2026-12-20' }, 30)).toBe('2026-12-20');
        expect(stepDay('2026-12-03', -1, range)).toBe('2026-12-03');
        expect(stepDay('2027-12-02', 1, range)).toBe('2027-12-02');
        expect(stepDay('2026-12-31', 1, range)).toBe('2027-01-01');
    });

    it('crosses month and leap-year ends', () => {
        expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
        expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    });

    it('explains a day that cannot be saved', () => {
        expect(followUpError('', range)).toBeNull();
        expect(followUpError('2026-12-09', range)).toBeNull();
        expect(followUpError('2026-12-02', range)).toMatch(/passed/);
        expect(followUpError('2027-12-03', range)).toMatch(/a year/);
        expect(followUpError('2026-02-30', range)).toMatch(/again/);
        expect(followUpError('2026-12-02', undefined)).toBeNull();
    });
});
