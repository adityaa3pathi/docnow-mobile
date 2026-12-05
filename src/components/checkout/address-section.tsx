import { Plus } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ADDRESS_ICONS } from '@/components/location/address-card';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { addressLabel, type SavedAddress } from '@/lib/checkout';
import { addressSubtitle, addressTitle, landmarkLine } from '@/lib/location/address-details';
import { addressIconKind } from '@/lib/location/address-icon';

import { Section } from './section';

interface Props {
    /** The address the sample is collected from; null when none is saved yet. */
    address: SavedAddress | null;
    /** Opens Choose address (pick, add, edit or delete). */
    onChange: () => void;
    disabled?: boolean;
}

/** Step 1 of the cart: where the sample is collected, with "Change" to choose or add another. */
export function AddressSection({ address, onChange, disabled }: Props) {
    if (!address) {
        return (
            <Section step={1} title="Sample collection address">
                <Text style={styles.muted}>Add the place the sample collector should come to.</Text>
                <Pressable
                    onPress={onChange}
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityLabel="Add an address"
                    style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
                    <Plus size={18} color={Colors.primary} />
                    <Text style={styles.addText}>Add an address</Text>
                </Pressable>
            </Section>
        );
    }
    const Icon = ADDRESS_ICONS[addressIconKind(address)];
    return (
        <Section step={1} title="Sample collection address">
            <View style={styles.row}>
                <View style={styles.icon}>
                    <Icon size={18} color={Colors.primary} />
                </View>
                <View style={styles.text}>
                    <Text style={styles.title} numberOfLines={2}>
                        {addressTitle(address)}
                    </Text>
                    <Text style={styles.detail} numberOfLines={2}>
                        {addressSubtitle(address)}
                    </Text>
                    {landmarkLine(address.landmark) ? (
                        <Text style={styles.detail} numberOfLines={1}>
                            {landmarkLine(address.landmark)}
                        </Text>
                    ) : null}
                </View>
                <Pressable
                    onPress={onChange}
                    disabled={disabled}
                    hitSlop={6}
                    style={styles.change}
                    accessibilityRole="button"
                    accessibilityLabel={`Change the address ${addressLabel(address)}`}>
                    <Text style={styles.changeText}>Change</Text>
                </Pressable>
            </View>
        </Section>
    );
}

const styles = StyleSheet.create({
    muted: { ...Type.small, color: Colors.inkMuted },
    row: { flexDirection: 'row', alignItems: 'center', gap: Space[3] },
    icon: {
        width: 36,
        height: 36,
        borderRadius: Radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primarySoft,
    },
    text: { flex: 1, gap: 2 },
    title: { ...Type.bodyStrong, fontFamily: Fonts.semibold, color: Colors.ink },
    detail: { ...Type.small, color: Colors.inkMuted },
    change: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
    changeText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
    add: {
        minHeight: 44,
        flexDirection: 'row',
        gap: Space[2],
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: Radius.md,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: Colors.borderStrong,
    },
    pressed: { backgroundColor: Colors.surfaceMuted },
    addText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
});
