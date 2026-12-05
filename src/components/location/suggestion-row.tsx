import { Clock, MapPin } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import type { PlaceSuggestion } from '@/lib/checkout/api';
import { highlight } from '@/lib/location/highlight';

interface Props {
    suggestion: PlaceSuggestion;
    /** What was typed, bolded where it appears. Empty for a recent search. */
    query?: string;
    recent?: boolean;
    disabled?: boolean;
    onPress: () => void;
}

/** One place in the search list: name with the typed words in bold, the area under it. */
export function SuggestionRow({ suggestion, query = '', recent = false, disabled = false, onPress }: Props) {
    const Icon = recent ? Clock : MapPin;
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={suggestion.subtitle ? `${suggestion.title}, ${suggestion.subtitle}` : suggestion.title}
            accessibilityState={{ disabled }}>
            <View style={styles.icon}>
                <Icon size={18} color={Colors.inkMuted} />
            </View>
            <View style={styles.text}>
                <Text style={styles.title} numberOfLines={1}>
                    {highlight(suggestion.title, query).map((run, i) => (
                        <Text key={i} style={run.match ? styles.match : undefined}>
                            {run.text}
                        </Text>
                    ))}
                </Text>
                {suggestion.subtitle ? (
                    <Text style={styles.sub} numberOfLines={1}>
                        {highlight(suggestion.subtitle, query).map((run, i) => (
                            <Text key={i} style={run.match ? styles.subMatch : undefined}>
                                {run.text}
                            </Text>
                        ))}
                    </Text>
                ) : null}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[3],
        paddingVertical: Space[2],
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.border,
    },
    pressed: { backgroundColor: Colors.surfaceMuted },
    icon: {
        width: 36,
        height: 36,
        borderRadius: Radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.surfaceMuted,
    },
    text: { flex: 1, gap: 2 },
    title: { ...Type.body, color: Colors.inkMuted },
    match: { fontFamily: Fonts.bold, color: Colors.ink },
    sub: { ...Type.small, color: Colors.inkSubtle },
    subMatch: { fontFamily: Fonts.semibold, color: Colors.inkMuted },
});
