/**
 * The last places picked from search, newest first, for the empty search box and the Choose
 * address screen. Pure list rules here; reading and writing the phone is in recent-searches-store.ts.
 */
import type { PlaceSuggestion } from '@/lib/checkout/api';

export const RECENT_LIMIT = 5;

export type RecentSearch = PlaceSuggestion;

/** Puts `pick` first, drops an older copy of the same place, keeps the last five. */
export function addRecent(list: readonly RecentSearch[], pick: RecentSearch): RecentSearch[] {
    const same = (r: RecentSearch) =>
        r.placeId === pick.placeId || (r.title.trim().toLowerCase() === pick.title.trim().toLowerCase() && r.subtitle.trim().toLowerCase() === pick.subtitle.trim().toLowerCase());
    return [{ placeId: pick.placeId, title: pick.title, subtitle: pick.subtitle }, ...list.filter((r) => !same(r))].slice(0, RECENT_LIMIT);
}

/** Reads the stored text back; anything unreadable or malformed is dropped, never thrown. */
export function parseRecent(raw: string | null | undefined): RecentSearch[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        const out: RecentSearch[] = [];
        for (const item of value) {
            if (!item || typeof item !== 'object') continue;
            const { placeId, title, subtitle } = item as Record<string, unknown>;
            if (typeof placeId !== 'string' || !placeId || typeof title !== 'string' || !title) continue;
            out.push({ placeId, title, subtitle: typeof subtitle === 'string' ? subtitle : '' });
        }
        return out.slice(0, RECENT_LIMIT);
    } catch {
        return [];
    }
}
