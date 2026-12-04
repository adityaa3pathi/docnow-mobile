import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { payableView } from '@/lib/checkout';

interface Props {
    finalPayable: number;
    payAtCollection: boolean;
    hint: string | null;
    ready: boolean;
    busy: boolean;
    onPress: () => void;
    /** False inside a tab, where the tab bar already sits over the home indicator. */
    bottomInset?: boolean;
}

/** The sticky pay bar, the app's version of the website's MobileCheckoutBar. */
export function CheckoutBar({ finalPayable, payAtCollection, hint, ready, busy, onPress, bottomInset = true }: Props) {
    const insets = useSafeAreaInsets();
    const payable = payableView(finalPayable, payAtCollection);
    const off = !ready || busy;

    return (
        <View style={[styles.bar, { paddingBottom: Space[3] + (bottomInset ? insets.bottom : 0) }]}>
            {hint ? (
                <Text style={styles.hint} accessibilityLiveRegion="polite">
                    {hint}
                </Text>
            ) : null}
            <View style={styles.row}>
                <View style={styles.amount}>
                    <Text style={styles.amountLabel}>{payable.label}</Text>
                    <Text style={styles.amountValue}>{payable.amount}</Text>
                </View>
                <Pressable
                    onPress={onPress}
                    disabled={off}
                    accessibilityRole="button"
                    accessibilityLabel={busy ? 'Placing your order' : payable.cta}
                    accessibilityState={{ disabled: off, busy }}
                    style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed, off && styles.off]}>
                    {busy ? <ActivityIndicator color={Colors.onPrimary} /> : null}
                    <Text style={styles.ctaText}>{busy ? 'Placing' : payable.cta}</Text>
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    bar: {
        gap: Space[1],
        paddingHorizontal: Space[4],
        paddingTop: Space[3],
        borderTopWidth: 1,
        borderTopColor: Colors.border,
        backgroundColor: Colors.surface,
    },
    hint: { ...Type.small, color: Colors.warningInk },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space[4] },
    amount: { gap: Space[1] },
    amountLabel: { ...Type.small, color: Colors.inkMuted },
    amountValue: { ...Type.titleSm, fontFamily: Fonts.bold, color: Colors.ink, fontVariant: ['tabular-nums'] },
    cta: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[2],
        minHeight: 48,
        paddingHorizontal: Space[6],
        borderRadius: Radius.md,
        backgroundColor: Colors.primary,
    },
    ctaPressed: { backgroundColor: Colors.primaryHover },
    off: { opacity: 0.5 },
    ctaText: { ...Type.bodyStrong, color: Colors.onPrimary },
});
