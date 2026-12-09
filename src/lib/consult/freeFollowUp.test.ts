import { describe, expect, it } from 'vitest';
import { followUpParams, freeFollowUpRoute, freeFollowUpText, istDayEnd, queryProblem, slotsBefore, slotsInWindow } from './freeFollowUp';
import type { FreeFollowUp } from './types';

const base = { visitId: 'v1', doctorId: 'd1', patientId: 'p1' };

describe('free follow-up helpers', () => {
    it('ends an IST day at IST midnight', () => {
        expect(new Date(istDayEnd('2026-12-08')).toISOString()).toBe('2026-12-08T18:30:00.000Z');
        expect(istDayEnd('soon')).toBeNaN();
    });

    it('routes to the doctor screen with the person, the visit and the last day', () => {
        expect(freeFollowUpRoute({ ...base, until: '2026-12-08' })).toEqual({
            pathname: '/consult/doctor/[id]', params: { id: 'd1', patientId: 'p1', followUpOf: 'v1', until: '2026-12-08' },
        });
    });

    it('keeps only times inside the window', () => {
        const slots = [{ startsAt: '2026-12-08T18:00:00.000Z' }, { startsAt: '2026-12-08T18:30:00.000Z' }];
        expect(slotsInWindow(slots, '2026-12-08')).toEqual([slots[0]]);
        expect(slotsInWindow(slots, undefined)).toEqual(slots);
        expect(slotsBefore(slots, '2026-12-08T18:30:00.000Z')).toEqual([slots[0]]);
        expect(slotsBefore(slots, null)).toEqual(slots);
    });

    it('reads both route params, or none', () => {
        expect(followUpParams({ followUpOf: 'v1', until: '2026-12-08' })).toEqual({ followUpOf: 'v1', until: '2026-12-08' });
        expect(followUpParams({ followUpOf: 'v1' })).toBeNull();
        expect(followUpParams({ followUpOf: 'v1', until: 'x' })).toBeNull();
    });

    it('words each state, and hides used and expired ones', () => {
        const free: FreeFollowUp = { ...base, state: 'AVAILABLE', kind: 'FREE', until: '2026-12-08', untilAt: '', doctorMissedAt: null };
        expect(freeFollowUpText(free, 'Dr. Meera')).toEqual({ title: 'Free follow-up', body: 'Book a follow-up with Dr. Meera at no charge by Tue, 8 Dec 2026.' });
        expect(freeFollowUpText({ ...free, kind: 'REBOOK' }, 'Dr. Meera')?.body).toMatch(/missed your follow-up/);
        expect(freeFollowUpText({ ...base, state: 'QUERY', reason: 'REBOOK_EXPIRED', canRaiseQuery: true, query: null }, 'Dr. Meera')?.body).toMatch(/window has ended/);
        expect(freeFollowUpText({ ...base, state: 'USED', consultationId: 'c' }, 'Dr. Meera')).toBeNull();
        expect(freeFollowUpText({ ...base, state: 'EXPIRED', until: '2026-12-08' }, 'Dr. Meera')).toBeNull();
    });

    it('checks the query length', () => {
        expect(queryProblem('short')).toMatch(/at least 10/);
        expect(queryProblem('x'.repeat(1001))).toMatch(/under 1000/);
        expect(queryProblem('The doctor did not come')).toBeNull();
    });
});
