import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Shadow, Space, Type } from '@/constants/theme';
import {
    addresses as addressApi,
    centreFor,
    hasCoords,
    PINCODE_LENGTH,
    validateAddress,
    type SavedAddress,
} from '@/lib/checkout';
import { pickLocation, type PickedSpot, type Point } from '@/lib/checkout/pick-request';
import { friendlyError } from '@/lib/consult/api';

interface Props {
    /** Set to edit a saved address; the server replaces it and returns a new id. */
    address?: SavedAddress | null;
    /** A spot already confirmed on the map (Choose address): the sheet starts at the details step. */
    spot?: PickedSpot | null;
    onClose: () => void;
    onSaved: (address: SavedAddress) => void;
}

/**
 * Pick the spot on the full-screen map (only a spot we collect at can be confirmed), then add the
 * house details here. Mounted only while open, so every visit starts from the saved address.
 */
export function AddressSheet({ address, spot: startSpot, onClose, onSaved }: Props) {
    // 'picking' while the full-screen map is open: the sheet hides so the map route shows.
    const [step, setStep] = useState<'picking' | 'details'>('picking');
    const [centre, setCentre] = useState<Point>(() => centreFor(address));
    const [picked, setPicked] = useState<string>('');
    const [city, setCity] = useState(address?.city ?? '');
    const [pincode, setPincode] = useState(address?.pincode ?? '');
    const [line1, setLine1] = useState(address?.line1 ?? '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [pincodeFound, setPincodeFound] = useState(false);
    const picking = useRef(false);

    /** Opens the map; a confirmed spot fills the form, backing out leaves things as they were. */
    async function chooseSpot(from: Point | null) {
        // A double tap would open two maps and show this sheet over the second one.
        if (picking.current) return null;
        picking.current = true;
        setStep('picking');
        const spot = await pickLocation({ point: from });
        picking.current = false;
        if (!spot) return false;
        fill(spot);
        return true;
    }

    function fill(spot: PickedSpot) {
        setCentre({ latitude: spot.latitude, longitude: spot.longitude });
        setPicked(spot.place.formattedAddress);
        // The new spot's own city and pincode, never the old address's. A pincode the map found
        // was checked with the lab partner, so it stays as found.
        setCity(spot.place.city);
        setPincode(spot.place.pincode);
        setPincodeFound(Boolean(spot.place.pincode));
        setError('');
        setStep('details');
    }

    const opened = useRef(false);
    const openMap = useEffectEvent(async () => {
        if (startSpot) return fill(startSpot);
        if ((await chooseSpot(hasCoords(address) ? centreFor(address) : null)) === false) onClose();
    });
    useEffect(() => {
        // Once per mount: React's dev-mode double effect must not open the map twice.
        if (opened.current) return;
        opened.current = true;
        void openMap();
    }, []);

    async function save() {
        const input = {
            line1: line1.trim(),
            city: city.trim(),
            pincode: pincode.trim(),
            lat: String(centre.latitude),
            long: String(centre.longitude),
        };
        const problem = validateAddress(input);
        if (problem) {
            setError(problem);
            return;
        }
        setSaving(true);
        setError('');
        try {
            const saved = address ? await addressApi.update(address.id, input) : await addressApi.add(input);
            onSaved(saved);
            onClose();
        } catch (e) {
            setError(friendlyError(e, 'We could not save this address. Please try again.'));
        } finally {
            setSaving(false);
        }
    }

    const close = () => {
        if (saving) return;
        onClose();
    };

    return (
        <Modal visible={step === 'details'} animationType="slide" transparent onRequestClose={close}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
                <View style={styles.sheet}>
                    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
                        <Text style={styles.title} accessibilityRole="header">
                            Add the address details
                        </Text>
                        {picked ? <Text style={styles.picked}>{picked}</Text> : null}
                        <Text style={styles.label}>House, flat or building</Text>
                        <TextInput
                            style={styles.input}
                            value={line1}
                            onChangeText={setLine1}
                            placeholder="For example, EWS/2/9, Ashiana Greens"
                            placeholderTextColor={Colors.inkSubtle}
                            accessibilityLabel="House, flat or building"
                            accessibilityHint="Helps the sample collector find you"
                        />
                        <Text style={styles.label}>City</Text>
                        <TextInput
                            style={styles.input}
                            value={city}
                            onChangeText={setCity}
                            placeholder="City"
                            placeholderTextColor={Colors.inkSubtle}
                            accessibilityLabel="City"
                        />
                        <Text style={styles.label}>Pincode</Text>
                        <TextInput
                            style={styles.input}
                            value={pincode}
                            onChangeText={(text) => setPincode(text.replace(/[^0-9]/g, ''))}
                            editable={!pincodeFound}
                            keyboardType="number-pad"
                            maxLength={PINCODE_LENGTH}
                            placeholder="6-digit pincode"
                            placeholderTextColor={Colors.inkSubtle}
                            accessibilityLabel="Pincode"
                        />
                        {error ? <Notice tone="error">{error}</Notice> : null}
                        <ActionButton label="Save address" busyLabel="Saving" busy={saving} onPress={save} />
                        <Pressable
                            style={styles.secondary}
                            onPress={async () => {
                                if ((await chooseSpot(centre)) === false) setStep('details');
                            }}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel="Change the location">
                            <Text style={styles.secondaryText}>Change the location</Text>
                        </Pressable>

                        <Pressable
                            style={styles.secondary}
                            onPress={close}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel="Cancel">
                            <Text style={styles.secondaryText}>Cancel</Text>
                        </Pressable>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(31,26,43,0.4)' },
    sheet: {
        maxHeight: '92%',
        borderTopLeftRadius: Radius.xl,
        borderTopRightRadius: Radius.xl,
        backgroundColor: Colors.surface,
        ...Shadow.raised,
    },
    content: { padding: Space[6], gap: Space[2] },
    title: { ...Type.titleSm, color: Colors.ink, marginBottom: Space[1] },
    label: { ...Type.bodyStrong, marginTop: Space[2], color: Colors.ink },
    input: {
        ...Type.body,
        minHeight: 44,
        paddingHorizontal: Space[3],
        paddingVertical: Space[2],
        borderWidth: 1,
        borderColor: Colors.borderStrong,
        borderRadius: Radius.md,
        color: Colors.ink,
    },
    picked: { ...Type.small, color: Colors.inkMuted },
    secondary: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
    secondaryText: { ...Type.bodyStrong, color: Colors.ink },
});
