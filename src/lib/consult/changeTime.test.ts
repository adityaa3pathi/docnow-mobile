import { describe, expect, it } from 'vitest';
import { canChangeTime, changeTimeRules, cutoffText, movableSlots } from './changeTime';

const rules = { allowed: true, reason: null, used: 1, max: 2, cutoffMinutes: 120, deadline: '' };

describe('change time', () => {
    it('writes the rules plainly', () => {
        expect(changeTimeRules(rules)).toBe('Free, with the same doctor, until 2 hours before the start. 1 of 2 changes left.');
        expect(changeTimeRules({ ...rules, used: 0, max: 1, cutoffMinutes: 90 })).toBe('Free, with the same doctor, until 90 minutes before the start. 1 of 1 change left.');
        expect(changeTimeRules({ ...rules, used: 5 })).toContain('0 of 2 changes left.');
        expect(cutoffText(60)).toBe('1 hour');
    });

    it('offers only other times far enough ahead', () => {
        const now = Date.parse('2026-12-01T00:00:00Z');
        const slot = (id: string, iso: string) => ({ id, startsAt: iso, endsAt: iso });
        const slots = [slot('current', '2026-12-02T05:00:00Z'), slot('soon', '2026-12-01T00:10:00Z'), slot('ok', '2026-12-03T05:00:00Z')];
        expect(movableSlots(slots, '2026-12-02T05:00:00.000Z', now).map((s) => s.id)).toEqual(['ok']);
        // The booking's own lead time: 5 minutes lets the 10-minute slot through.
        expect(movableSlots(slots, '2026-12-02T05:00:00.000Z', now, 5).map((s) => s.id)).toEqual(['soon', 'ok']);
    });

    it('only the booker, only confirmed, only when the server allows it', () => {
        expect(canChangeTime({ status: 'CONFIRMED', selfReschedule: rules })).toBe(true);
        expect(canChangeTime({ status: 'CONFIRMED', selfReschedule: { ...rules, allowed: false } })).toBe(false);
        expect(canChangeTime({ status: 'WAITING', selfReschedule: rules })).toBe(false);
        expect(canChangeTime({ status: 'CONFIRMED', isBookedForYou: true, selfReschedule: rules })).toBe(false);
        // An instant consult has no time to move, whatever the server sends.
        expect(canChangeTime({ status: 'CONFIRMED', isInstant: true, selfReschedule: rules })).toBe(false);
        // Older servers leave selfReschedule out.
        expect(canChangeTime({ status: 'CONFIRMED' })).toBe(false);
    });
});
