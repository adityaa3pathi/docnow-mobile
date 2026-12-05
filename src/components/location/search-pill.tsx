import { Search } from 'lucide-react-native';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Colors, Radius, Shadow, Space, Type } from '@/constants/theme';

export const SEARCH_PLACEHOLDER = 'Search area, street or building';

/** Looks like a search box; a tap opens the full-screen search page. */
export function SearchPill({ onPress, raised = false }: { onPress: () => void; raised?: boolean }) {
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.pill, raised && styles.raised, pressed && styles.pressed]}
            accessibilityRole="search"
            accessibilityLabel="Search for an area, street or building">
            <Search size={18} color={Colors.primary} />
            <Text style={styles.text} numberOfLines={1}>
                {SEARCH_PLACEHOLDER}
            </Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    pill: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[2],
        paddingHorizontal: Space[3],
        borderRadius: Radius.md,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.surface,
    },
    raised: { borderColor: Colors.surface, ...Shadow.raised },
    pressed: { backgroundColor: Colors.surfaceMuted },
    text: { ...Type.body, flex: 1, color: Colors.inkSubtle },
});
