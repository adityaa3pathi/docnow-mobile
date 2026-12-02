/**
 * P12 follow-ups: the day the doctor wants to see the patient again (an IST calendar day,
 * YYYY-MM-DD) and what it is for. The server sends the range a doctor may pick from
 * (`followUpRange` on the consultation record) and re-checks the day on save.
 */

export interface FollowUpRange {
    /** First day allowed: the day after the visit (never today or earlier). */
    min: string;
    /** Last day allowed: a year after the visit. */
    max: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const dayLabel = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function dateOf(day: string): Date | null {
    if (!DAY.test(day)) return null;
    const d = new Date(`${day}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day ? null : d;
}

/**
 * "Thu, 10 Dec 2026" for 2026-12-10. A calendar day, so never shifted by the phone's time zone.
 * Built from parts: ICU versions differ on the commas in en-IN ("10 Dec, 2026" on newer ones).
 */
export function formatFollowUpDay(day: string): string {
    const d = dateOf(day);
    if (!d) return day;
    const parts = dayLabel.formatToParts(d);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
    return `${part('weekday')}, ${part('day')} ${part('month')} ${part('year')}`;
}

/** One line for record views: the day (and note) on new notes, the days number on old ones. */
export function followUpLine(n: { followUpOn?: string | null; followUpNote?: string | null; followUpDays?: number | null } | null | undefined): string | null {
    if (!n) return null;
    if (n.followUpOn) return `Follow-up on ${formatFollowUpDay(n.followUpOn)}${n.followUpNote ? `: ${n.followUpNote}` : ''}`;
    return n.followUpDays ? `Follow-up advised in ${n.followUpDays} days` : null;
}

const IST_OFFSET_MS = 330 * 60_000;

/** Today's IST calendar day, YYYY-MM-DD. */
export const istToday = (now = new Date()) => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** The reminder goes the day before, so a follow-up still gets one only while that is ahead of us. */
export function remindsBefore(day: string | null, now = new Date()): boolean {
    return !!day && addDays(day, -1) >= istToday(now);
}

/** The day `n` days after `day` (negative goes back). */
export function addDays(day: string, n: number): string {
    const d = dateOf(day);
    return d ? new Date(d.getTime() + n * DAY_MS).toISOString().slice(0, 10) : day;
}

const clamp = (day: string, r: FollowUpRange) => (day < r.min ? r.min : day > r.max ? r.max : day);

/** Quick picks on the doctor's pad, counted from the visit day (or today, once the visit is past). */
export const FOLLOW_UP_PRESETS = [
    { label: '1 week', days: 7 },
    { label: '2 weeks', days: 14 },
    { label: '1 month', days: 30 },
    { label: '3 months', days: 90 },
    { label: '6 months', days: 180 },
] as const;

/** The day a quick pick lands on, kept inside the range. */
export function presetDay(range: FollowUpRange, days: number): string {
    return clamp(addDays(addDays(range.min, -1), days), range);
}

/** Moves a picked day by `n` days without leaving the range. */
export function stepDay(day: string, n: number, range: FollowUpRange): string {
    return clamp(addDays(day, n), range);
}

/** Why a picked day cannot be saved, or null when it can (or when none is picked). */
export function followUpError(day: string, range: FollowUpRange | undefined): string | null {
    if (!day) return null;
    if (!dateOf(day)) return 'Pick the follow-up date again.';
    if (!range) return null;
    if (day < range.min) return 'The follow-up date has passed. Pick a new one.';
    if (day > range.max) return 'The follow-up can be at most a year after the visit.';
    return null;
}
