/**
 * The doctor's consultation search: part of a patient's name and a range of Indian calendar days
 * (YYYY-MM-DD, both included), as GET /doctor/me/consultations takes them.
 */
import { istDayKey, serverNow } from './time';

export type HistoryScope = 'upcoming' | 'past';
export type RangePreset = 'any' | 'last7' | 'last30' | 'last90' | 'next7' | 'next30' | 'custom';

export interface HistoryFilters {
    q: string;
    from: string;
    to: string;
}

export const NO_FILTERS: HistoryFilters = { q: '', from: '', to: '' };

export const PRESETS: Record<HistoryScope, { value: RangePreset; label: string }[]> = {
    past: [
        { value: 'any', label: 'Any time' },
        { value: 'last7', label: 'Last 7 days' },
        { value: 'last30', label: 'Last 30 days' },
        { value: 'last90', label: 'Last 90 days' },
        { value: 'custom', label: 'Custom' },
    ],
    upcoming: [
        { value: 'any', label: 'Any time' },
        { value: 'next7', label: 'Next 7 days' },
        { value: 'next30', label: 'Next 30 days' },
        { value: 'custom', label: 'Custom' },
    ],
};

const DAY_MS = 86_400_000;
/** The Indian calendar day `days` from today (negative for the past). */
export const istDayFromToday = (days: number, now = serverNow()) => istDayKey(new Date(now + days * DAY_MS).toISOString());

/** The from/to days a quick range stands for; "today" counts as one of the days. */
export function presetRange(preset: RangePreset, now = serverNow()): { from: string; to: string } {
    switch (preset) {
        case 'last7': return { from: istDayFromToday(-6, now), to: istDayFromToday(0, now) };
        case 'last30': return { from: istDayFromToday(-29, now), to: istDayFromToday(0, now) };
        case 'last90': return { from: istDayFromToday(-89, now), to: istDayFromToday(0, now) };
        case 'next7': return { from: istDayFromToday(0, now), to: istDayFromToday(6, now) };
        case 'next30': return { from: istDayFromToday(0, now), to: istDayFromToday(29, now) };
        default: return { from: '', to: '' };
    }
}

export const badRange = (f: Pick<HistoryFilters, 'from' | 'to'>) => !!f.from && !!f.to && f.from > f.to;
export const isFiltered = (f: HistoryFilters) => !!(f.q.trim() || f.from || f.to);

/** The query parameters: blanks left out. */
export function historyParams(f: HistoryFilters): { q?: string; from?: string; to?: string } {
    const q = f.q.trim();
    return { ...(q ? { q } : {}), ...(f.from ? { from: f.from } : {}), ...(f.to ? { to: f.to } : {}) };
}
