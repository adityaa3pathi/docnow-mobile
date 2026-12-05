import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Colors, Radius, Space, Type } from '@/constants/theme';
import { location as locationApi, type PlaceSuggestion, type ServerPlace } from '@/lib/checkout';

export type FoundPlace = ServerPlace & { latitude: number; longitude: number };

interface Props {
    /** Where the map is, so nearby places come first. */
    near?: { latitude: number; longitude: number };
    onPick: (place: FoundPlace) => void;
}

export const SEARCH_MIN = 3;
export const SEARCH_DELAY_MS = 350;

/**
 * Google place search through the server, like the website's search box: suggestions as you type,
 * and a pick moves the map. One session token covers a search and its pick (Google bills them together).
 */
export function PlaceSearch({ near, onPick }: Props) {
    const [text, setText] = useState('');
    const [results, setResults] = useState<PlaceSuggestion[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const session = useRef<string>('');
    const run = useRef(0);
    /** The name a pick wrote into the box: showing it must not start a new search. */
    const pickedText = useRef<string | null>(null);
    const nearRef = useRef(near);
    useEffect(() => {
        nearRef.current = near;
    }, [near]);

    function type(value: string) {
        pickedText.current = null;
        setText(value);
        if (value.trim().length < SEARCH_MIN) {
            ++run.current;
            setResults([]);
            setBusy(false);
        }
    }

    useEffect(() => {
        const q = text.trim();
        if (q.length < SEARCH_MIN || text === pickedText.current) return;
        const mine = ++run.current;
        const timer = setTimeout(async () => {
            // A pick since this was typed owns the box now.
            if (mine !== run.current) return;
            session.current ||= randomUUID();
            setBusy(true);
            setError('');
            try {
                const found = await locationApi.search(q, session.current, nearRef.current);
                if (mine === run.current) setResults(found.slice(0, 5));
            } catch {
                if (mine === run.current) {
                    setResults([]);
                    setError('Search is not working right now. Move the map to your place instead.');
                }
            } finally {
                if (mine === run.current) setBusy(false);
            }
        }, SEARCH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [text]);

    async function pick(s: PlaceSuggestion) {
        const mine = ++run.current;
        setBusy(true);
        setError('');
        try {
            const place = await locationApi.place(s.placeId, session.current || randomUUID());
            if (mine !== run.current) return;
            session.current = '';
            setResults([]);
            pickedText.current = s.title;
            setText(s.title);
            onPick(place);
        } catch {
            if (mine === run.current) setError('Could not open that place. Try another, or move the map.');
        } finally {
            if (mine === run.current) setBusy(false);
        }
    }

    return (
        <View style={styles.wrap}>
            <View style={styles.inputRow}>
                <TextInput
                    style={styles.input}
                    value={text}
                    onChangeText={type}
                    placeholder="Search your area, street or building"
                    placeholderTextColor={Colors.inkSubtle}
                    accessibilityLabel="Search for your address"
                    autoCorrect={false}
                    returnKeyType="search"
                />
                {busy ? <ActivityIndicator style={styles.spinner} color={Colors.primary} accessibilityLabel="Searching" /> : null}
            </View>
            {results.length ? (
                <View style={styles.list} accessibilityRole="list">
                    {results.map((s) => (
                        <Pressable
                            key={s.placeId}
                            onPress={() => pick(s)}
                            accessibilityRole="button"
                            accessibilityLabel={s.subtitle ? `${s.title}, ${s.subtitle}` : s.title}
                            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                            <Text style={styles.rowTitle} numberOfLines={1}>{s.title}</Text>
                            {s.subtitle ? <Text style={styles.rowSub} numberOfLines={1}>{s.subtitle}</Text> : null}
                        </Pressable>
                    ))}
                </View>
            ) : null}
            {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { gap: Space[1] },
    inputRow: { flexDirection: 'row', alignItems: 'center' },
    input: {
        ...Type.body,
        flex: 1,
        minHeight: 44,
        paddingHorizontal: Space[3],
        paddingVertical: Space[2],
        borderWidth: 1,
        borderColor: Colors.borderStrong,
        borderRadius: Radius.md,
        color: Colors.ink,
    },
    spinner: { position: 'absolute', right: Space[3] },
    list: { borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, overflow: 'hidden', backgroundColor: Colors.surface },
    row: { minHeight: 48, justifyContent: 'center', paddingHorizontal: Space[3], paddingVertical: Space[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
    rowPressed: { backgroundColor: Colors.surfaceMuted },
    rowTitle: { ...Type.bodyStrong, color: Colors.ink },
    rowSub: { ...Type.small, color: Colors.inkMuted },
    error: { ...Type.small, color: Colors.dangerInk },
});
