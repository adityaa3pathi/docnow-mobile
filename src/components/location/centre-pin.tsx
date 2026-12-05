import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Radius, Shadow, Space, Type } from '@/constants/theme';

const HEAD = 30;
const STEM = 14;
const LIFT = 14;
const native = Platform.OS !== 'web';

/**
 * The pin in the middle of the map. Its tip marks the spot; it lifts off its shadow while the map
 * moves and drops back when it settles. The bubble above says what the spot is for.
 */
export function CentrePin({ lifted }: { lifted: boolean }) {
    const [rise] = useState(() => new Animated.Value(0));

    useEffect(() => {
        Animated.spring(rise, { toValue: lifted ? 1 : 0, useNativeDriver: native, speed: 24, bounciness: lifted ? 0 : 8 }).start();
    }, [lifted, rise]);

    const translateY = rise.interpolate({ inputRange: [0, 1], outputRange: [0, -LIFT] });
    const shadowScale = rise.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] });

    return (
        <View style={styles.fill} pointerEvents="none">
            {/* The shadow sits exactly on the spot; the pin's tip stands on it. */}
            <Animated.View style={[styles.shadow, { transform: [{ scale: shadowScale }] }]} />
            <Animated.View style={[styles.pinBox, { transform: [{ translateY }] }]}>
                {!lifted ? (
                    <View style={styles.bubble} accessibilityLiveRegion="polite">
                        <Text style={styles.bubbleTitle}>Sample will be collected here</Text>
                        <Text style={styles.bubbleText}>Move the pin to adjust</Text>
                        <View style={styles.bubbleTail} />
                    </View>
                ) : null}
                <View style={styles.head}>
                    <View style={styles.dot} />
                </View>
                <View style={styles.stem} />
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
    shadow: { position: 'absolute', width: 12, height: 5, borderRadius: Radius.full, backgroundColor: 'rgba(20,15,31,0.35)' },
    // Bottom of the box (the stem's tip) on the centre line: shift it up by its own height.
    pinBox: { position: 'absolute', bottom: '50%', alignItems: 'center' },
    head: {
        width: HEAD,
        height: HEAD,
        borderRadius: Radius.full,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        ...Shadow.raised,
    },
    dot: { width: 10, height: 10, borderRadius: Radius.full, backgroundColor: Colors.onPrimary },
    stem: { width: 3, height: STEM, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: Colors.primary },
    bubble: {
        marginBottom: Space[2],
        paddingHorizontal: Space[3],
        paddingVertical: Space[2],
        borderRadius: Radius.md,
        backgroundColor: Colors.ink,
        alignItems: 'center',
        maxWidth: 260,
    },
    bubbleTitle: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.onPrimary, textAlign: 'center' },
    bubbleText: { ...Type.caption, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
    bubbleTail: {
        position: 'absolute',
        bottom: -6,
        width: 12,
        height: 12,
        backgroundColor: Colors.ink,
        transform: [{ rotate: '45deg' }],
    },
});
