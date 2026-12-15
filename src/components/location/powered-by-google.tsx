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
    // Quiet but still readable, as Google requires: small grey type pinned to the bottom of the list.
    mark: { ...Type.caption, fontSize: 10, lineHeight: 14, color: Colors.inkSubtle, textAlign: 'right', marginTop: 'auto', paddingTop: Space[6], paddingBottom: Space[1] },
    google: { fontFamily: Fonts.medium, color: Colors.inkSubtle },
});
