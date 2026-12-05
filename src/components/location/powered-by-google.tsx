import { StyleSheet, Text } from 'react-native';

import { Colors, Fonts, Space, Type } from '@/constants/theme';

/** Google's attribution for place search results, as plain text in DocNow's own type. */
export function PoweredByGoogle() {
    return (
        <Text style={styles.mark} accessibilityLabel="Search results powered by Google">
            powered by <Text style={styles.google}>Google</Text>
        </Text>
    );
}

const styles = StyleSheet.create({
    mark: { ...Type.caption, color: Colors.inkSubtle, textAlign: 'right', paddingVertical: Space[2] },
    google: { fontFamily: Fonts.semibold, color: Colors.inkMuted },
});
