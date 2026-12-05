// The only file that keeps recent searches on the phone, so recent-searches.ts stays pure.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { USER_KEYS } from '@/lib/storage-keys';

import { addRecent, parseRecent, type RecentSearch } from './recent-searches';

const KEY = USER_KEYS.recentPlaceSearches;

export async function readRecent(): Promise<RecentSearch[]> {
    try {
        return parseRecent(await AsyncStorage.getItem(KEY));
    } catch {
        return [];
    }
}

/** Saves a pick and returns the new list. A storage failure only loses the history. */
export async function rememberSearch(pick: RecentSearch): Promise<RecentSearch[]> {
    const next = addRecent(await readRecent(), pick);
    try {
        await AsyncStorage.setItem(KEY, JSON.stringify(next));
    } catch {
        // Nothing to tell the person: the pick itself still goes ahead.
    }
    return next;
}
