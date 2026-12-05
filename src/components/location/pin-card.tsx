import { CircleCheck, CircleX, MapPin } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/doctor/ui';
import { Colors, Fonts, Radius, Shadow, Space, Type } from '@/constants/theme';
import { canConfirm, serviceLine, splitPlace, type PinLookup } from '@/lib/checkout/pin';

interface Props {
    lookup: PinLookup;
    /** Still finding the phone: the spot is about to move, so it can't be confirmed yet. */
    finding?: boolean;
    onConfirm: () => void;
    onRetry: () => void;
    bottomInset: number;
}

/** The card under the map: the pinned spot's name and address, whether we collect there, and Confirm. */
export function PinCard({ lookup, finding = false, onConfirm, onRetry, bottomInset }: Props) {
    const line = serviceLine(lookup);
    const named = lookup.phase === 'named' ? splitPlace(lookup.place.formattedAddress) : null;
    const title = named?.title || (lookup.phase === 'named' ? lookup.place.city : '');
    const detail = named?.detail || (lookup.phase === 'named' ? [lookup.place.city, lookup.place.pincode].filter(Boolean).join(' - ') : '');

    return (
        <View style={[styles.card, { paddingBottom: Space[4] + bottomInset }]}>
            <Text style={styles.kicker}>Collection location</Text>
            {lookup.phase === 'loading' ? (
                <Shimmer />
            ) : (
                <View style={styles.placeRow} accessibilityLiveRegion="polite">
                    <MapPin size={22} color={Colors.primary} />
                    <View style={styles.placeText}>
                        {title ? (
                            <Text style={styles.title} numberOfLines={1}>
                                {title}
                            </Text>
                        ) : null}
                        {detail && detail !== title ? (
                            <Text style={styles.detail} numberOfLines={2}>
                                {detail}
                            </Text>
                        ) : null}
                        {line ? <ServiceRow line={line} onRetry={onRetry} /> : null}
                    </View>
                </View>
            )}
            <ActionButton label="Confirm location" disabled={finding || !canConfirm(lookup)} onPress={onConfirm} />
        </View>
    );
}

function ServiceRow({ line, onRetry }: { line: NonNullable<ReturnType<typeof serviceLine>>; onRetry: () => void }) {
    const color = line.tone === 'ok' ? Colors.successInk : line.tone === 'bad' ? Colors.dangerInk : Colors.inkMuted;
    return (
        <View style={[styles.service, line.tone === 'ok' && styles.serviceOk, line.tone === 'bad' && styles.serviceBad]}>
            {line.tone === 'ok' ? <CircleCheck size={16} color={color} /> : null}
            {line.tone === 'bad' ? <CircleX size={16} color={color} /> : null}
            <Text style={[styles.serviceText, { color }]}>{line.text}</Text>
            {line.retry ? (
                <Pressable onPress={onRetry} hitSlop={8} accessibilityRole="button" accessibilityLabel="Try again">
                    <Text style={styles.retry}>Try again</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

/** Grey bars that pulse where the name and address will appear. */
function Shimmer() {
    const [pulse] = useState(() => new Animated.Value(0.45));
    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
                Animated.timing(pulse, { toValue: 0.45, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
            ]),
        );
        loop.start();
        return () => loop.stop();
    }, [pulse]);
    return (
        <Animated.View style={[styles.shimmer, { opacity: pulse }]} accessibilityLabel="Finding the address" accessibilityRole="progressbar">
            <View style={[styles.bar, styles.barTitle]} />
            <View style={styles.bar} />
            <View style={[styles.bar, styles.barShort]} />
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    card: {
        marginTop: -Radius.xl,
        paddingTop: Space[4],
        paddingHorizontal: Space[4],
        gap: Space[3],
        borderTopLeftRadius: Radius.xl,
        borderTopRightRadius: Radius.xl,
        backgroundColor: Colors.surface,
        ...Shadow.raised,
    },
    kicker: { ...Type.caption, color: Colors.inkSubtle, textTransform: 'uppercase', letterSpacing: 0.6 },
    placeRow: { flexDirection: 'row', gap: Space[3], minHeight: 76 },
    placeText: { flex: 1, gap: 2 },
    title: { ...Type.bodyLg, fontFamily: Fonts.bold, color: Colors.ink },
    detail: { ...Type.small, color: Colors.inkMuted },
    service: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: Space[1],
        alignSelf: 'flex-start',
        marginTop: Space[2],
        paddingHorizontal: Space[2],
        paddingVertical: 2,
        borderRadius: Radius.sm,
        backgroundColor: Colors.surfaceMuted,
    },
    serviceOk: { backgroundColor: Colors.successSoft },
    serviceBad: { backgroundColor: Colors.dangerSoft },
    serviceText: { ...Type.small, fontFamily: Fonts.medium },
    retry: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary, marginLeft: Space[1] },
    shimmer: { minHeight: 76, gap: Space[2], justifyContent: 'center' },
    bar: { height: 12, borderRadius: Radius.sm, backgroundColor: Colors.surfaceMuted, width: '85%' },
    barTitle: { height: 18, width: '55%' },
    barShort: { width: '40%' },
});
