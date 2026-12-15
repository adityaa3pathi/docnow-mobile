import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, X } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Space, Type } from '@/constants/theme';
import type { PlaceSuggestion } from '@/lib/checkout/api';
import { readRecent, rememberSearch } from '@/lib/location/recent-searches-store';
import { searchRequest } from '@/lib/location/search-request';

import { PoweredByGoogle } from './powered-by-google';
import { SEARCH_PLACEHOLDER } from './search-pill';
import { SuggestionRow } from './suggestion-row';
import { SEARCH_MIN, usePlaceSearch } from './use-place-search';
import { useRouteRequest } from './use-route-request';

export const RECENT_KEY = ['location', 'recent-searches'] as const;

/**
 * Full-screen place search, opened with `searchPlace()`. Suggestions as you type with the typed
 * words in bold, recent searches while the box is empty; a pick answers the opener and closes.
 */
export function PlaceSearchScreen() {
    const insets = useSafeAreaInsets();
    const queryClient = useQueryClient();
    const request = useRouteRequest(searchRequest);
    const search = usePlaceSearch(request?.start.near);
    const recent = useQuery({ queryKey: RECENT_KEY, queryFn: readRecent, staleTime: Infinity });
    const [opening, setOpening] = useState(false);

    async function choose(s: PlaceSuggestion) {
        if (opening) return;
        setOpening(true);
        const place = await search.pick(s);
        if (!place) {
            setOpening(false);
            return;
        }
        queryClient.setQueryData(RECENT_KEY, await rememberSearch(s));
        searchRequest.answer(request, { place });
        router.back();
    }

    const typing = search.query.length >= SEARCH_MIN;
    const recents = recent.data ?? [];

    return (
        <View style={[styles.screen, { paddingTop: insets.top }]}>
            <StatusBar style="dark" />
            <View style={styles.top}>
                <Pressable onPress={() => router.back()} hitSlop={8} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
                    <ArrowLeft size={22} color={Colors.ink} />
                </Pressable>
                <View style={styles.box}>
                    <TextInput
                        style={styles.input}
                        value={search.text}
                        onChangeText={search.type}
                        placeholder={SEARCH_PLACEHOLDER}
                        placeholderTextColor={Colors.inkSubtle}
                        accessibilityLabel="Search for your address"
                        autoFocus
                        autoCorrect={false}
                        returnKeyType="search"
                    />
                    {search.busy ? (
                        <ActivityIndicator color={Colors.primary} accessibilityLabel="Searching" />
                    ) : search.text ? (
                        <Pressable onPress={() => search.type('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
                            <X size={18} color={Colors.inkMuted} />
                        </Pressable>
                    ) : null}
                </View>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Space[4] }]}>
                {search.error ? (
                    <Text style={styles.error} accessibilityLiveRegion="polite">
                        {search.error}
                    </Text>
                ) : null}

                {typing ? (
                    <>
                        {search.results.map((s) => (
                            <SuggestionRow key={s.placeId} suggestion={s} query={search.query} disabled={opening} onPress={() => void choose(s)} />
                        ))}
                        {!opening && !search.busy && !search.error && !search.results.length ? (
                            <Text style={styles.empty}>No places found. Try a different spelling or a nearby landmark.</Text>
                        ) : null}
                    </>
                ) : recents.length ? (
                    <>
                        <Text style={styles.heading} accessibilityRole="header">
                            Recent searches
                        </Text>
                        {recents.map((s) => (
                            <SuggestionRow key={s.placeId} suggestion={s} recent disabled={opening} onPress={() => void choose(s)} />
                        ))}
                    </>
                ) : (
                    <Text style={styles.empty}>Type at least {SEARCH_MIN} letters of your area, street or building.</Text>
                )}

                {/* Google's terms: credit it wherever its results (search hits or saved recents) are on screen. */}
                {(typing && search.results.length) || (!typing && recents.length) ? <PoweredByGoogle /> : null}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: Colors.surface },
    top: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[2],
        paddingHorizontal: Space[4],
        paddingVertical: Space[2],
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.border,
    },
    back: { width: 36, height: 44, justifyContent: 'center' },
    box: {
        flex: 1,
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[2],
        paddingHorizontal: Space[3],
        borderWidth: 1,
        borderColor: Colors.primary,
        borderRadius: Radius.md,
    },
    input: { ...Type.body, flex: 1, paddingVertical: Space[2], color: Colors.ink },
    // Grows to the screen so the Google credit sits at the bottom, away from the results.
    list: { flexGrow: 1, paddingHorizontal: Space[4] },
    heading: { ...Type.caption, color: Colors.inkSubtle, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: Space[4], marginBottom: Space[1] },
    empty: { ...Type.small, color: Colors.inkMuted, marginTop: Space[4] },
    error: { ...Type.small, color: Colors.dangerInk, marginTop: Space[3] },
});
