import { Briefcase, CircleX, Ellipsis, House, MapPin, type LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Fonts, Radius, Shadow, Space, Type } from '@/constants/theme';
import { addressLabel } from '@/lib/checkout/address';
import type { SavedAddress } from '@/lib/checkout/types';
import { addressIconKind, type AddressIconKind } from '@/lib/location/address-icon';
import { addressSubtitle, addressTitle } from '@/lib/location/address-details';

/** The icon for each kind of saved address (Home pill, cards, checkout). */
export const ADDRESS_ICONS: Record<AddressIconKind, LucideIcon> = { pin: MapPin, home: House, work: Briefcase, other: MapPin };

interface Props {
    address: SavedAddress;
    /** "1.2 km" from where the phone is; empty when either end is unknown. */
    distance: string;
    selected: boolean;
    /** Being checked with the lab partner, or being deleted. */
    checking: boolean;
    /** The lab partner turned this address down when it was tapped. */
    refused: boolean;
    disabled: boolean;
    onPress: () => void;
    onMenu: () => void;
}

/** A saved address: icon with its distance, the address, and a ⋯ menu for Edit and Delete. */
export function AddressCard({ address, distance, selected, checking, refused, disabled, onPress, onMenu }: Props) {
    const Icon = ADDRESS_ICONS[addressIconKind(address)];
    const label = addressLabel(address);
    return (
        <View style={[styles.card, selected && styles.cardOn, refused && styles.cardBad]}>
            <Pressable
                onPress={onPress}
                disabled={disabled}
                style={({ pressed }) => [styles.main, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Use ${label}${distance ? `, ${distance} away` : ''}`}
                accessibilityState={{ selected, disabled, busy: checking }}>
                <View style={styles.side}>
                    <View style={styles.icon}>
                        <Icon size={18} color={Colors.primary} />
                    </View>
                    {distance ? <Text style={styles.distance}>{distance}</Text> : null}
                </View>
                <View style={styles.text}>
                    <Text style={styles.title} numberOfLines={2}>
                        {addressTitle(address)}
                    </Text>
                    <Text style={styles.detail} numberOfLines={2}>
                        {addressSubtitle(address)}
                    </Text>
                    {selected ? <Text style={styles.selected}>Selected</Text> : null}
                    {refused ? (
                        <View style={styles.bad} accessibilityLiveRegion="polite">
                            <CircleX size={14} color={Colors.dangerInk} />
                            <Text style={styles.badText}>We don&apos;t collect here yet</Text>
                        </View>
                    ) : null}
                </View>
                {checking ? <ActivityIndicator color={Colors.primary} accessibilityLabel="Working on this address" /> : null}
            </Pressable>
            <Pressable
                onPress={onMenu}
                disabled={disabled}
                hitSlop={8}
                style={styles.more}
                accessibilityRole="button"
                accessibilityLabel={`More options for ${label}`}>
                <Ellipsis size={20} color={Colors.inkMuted} />
            </Pressable>
        </View>
    );
}

interface MenuProps {
    address: SavedAddress | null;
    onEdit: (address: SavedAddress) => void;
    onDelete: (address: SavedAddress) => void;
    onClose: () => void;
}

/** The ⋯ menu as a small bottom sheet. */
export function AddressMenu({ address, onEdit, onDelete, onClose }: MenuProps) {
    const insets = useSafeAreaInsets();
    return (
        <Modal visible={Boolean(address)} transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close menu">
                <View style={[styles.menu, { paddingBottom: insets.bottom + Space[3] }]} onStartShouldSetResponder={() => true}>
                    {address ? (
                        <>
                            <Text style={styles.menuTitle} numberOfLines={2}>
                                {addressLabel(address)}
                            </Text>
                            <Pressable style={styles.menuRow} onPress={() => onEdit(address)} accessibilityRole="button" accessibilityLabel="Edit address">
                                <Text style={styles.menuText}>Edit</Text>
                            </Pressable>
                            <Pressable style={styles.menuRow} onPress={() => onDelete(address)} accessibilityRole="button" accessibilityLabel="Delete address">
                                <Text style={[styles.menuText, styles.danger]}>Delete</Text>
                            </Pressable>
                        </>
                    ) : null}
                </View>
            </Pressable>
        </Modal>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        borderRadius: Radius.lg,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.surface,
        overflow: 'hidden',
    },
    cardOn: { borderColor: Colors.primary },
    cardBad: { borderColor: Colors.danger },
    main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Space[3], padding: Space[4] },
    pressed: { backgroundColor: Colors.surfaceMuted },
    side: { alignItems: 'center', gap: Space[1], width: 48, alignSelf: 'flex-start' },
    icon: {
        width: 36,
        height: 36,
        borderRadius: Radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primarySoft,
    },
    distance: { ...Type.caption, color: Colors.inkSubtle },
    text: { flex: 1, gap: 2 },
    title: { ...Type.bodyStrong, fontFamily: Fonts.semibold, color: Colors.ink },
    detail: { ...Type.small, color: Colors.inkMuted },
    selected: { ...Type.caption, fontFamily: Fonts.semibold, color: Colors.primary, marginTop: Space[1] },
    bad: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[1],
        alignSelf: 'flex-start',
        marginTop: Space[1],
        paddingHorizontal: Space[2],
        paddingVertical: 2,
        borderRadius: Radius.sm,
        backgroundColor: Colors.dangerSoft,
    },
    badText: { ...Type.small, fontFamily: Fonts.medium, color: Colors.dangerInk },
    more: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center' },
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(31,26,43,0.4)' },
    menu: {
        paddingTop: Space[4],
        paddingHorizontal: Space[4],
        borderTopLeftRadius: Radius.xl,
        borderTopRightRadius: Radius.xl,
        backgroundColor: Colors.surface,
        ...Shadow.raised,
    },
    menuTitle: { ...Type.small, color: Colors.inkMuted, marginBottom: Space[2] },
    menuRow: { minHeight: 52, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
    menuText: { ...Type.bodyLg, fontFamily: Fonts.medium, color: Colors.ink },
    danger: { color: Colors.dangerInk },
});
