import { Briefcase, House, Lock, MapPin, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
    Keyboard,
    KeyboardAvoidingView,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    type TextInputProps,
} from 'react-native';

import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Fonts, Radius, Shadow, Space, Type } from '@/constants/theme';
import { addresses as addressApi } from '@/lib/checkout/api';
import type { PickedPlace } from '@/lib/checkout/address';
import { splitPlace } from '@/lib/checkout/pin';
import type { Point } from '@/lib/checkout/pick-request';
import type { SavedAddress } from '@/lib/checkout/types';
import { friendlyError } from '@/lib/consult/api';
import {
    ADDRESS_LABELS,
    LIMITS,
    toAddressInput,
    validateDetails,
    type AddressLabel,
    type DetailsField,
    type DetailsForm,
} from '@/lib/location/address-details';

const LABEL_ICONS: Record<AddressLabel, LucideIcon> = { Home: House, Work: Briefcase, Other: MapPin };

interface Props {
    spot: Point & { place: PickedPlace };
    form: DetailsForm;
    pincodeLocked: boolean;
    onForm: (next: DetailsForm) => void;
    /** Set when editing: the server replaces this row and returns a new id. */
    edit?: SavedAddress | null;
    /** Back to the map to move the pin; the form keeps what was typed. */
    onChangeSpot: () => void;
    onSaved: (address: SavedAddress) => void;
    /** Tells the screen a save is running, so it keeps the sheet open until it lands. */
    onSaving?: (saving: boolean) => void;
    bottomInset: number;
}

/**
 * The details step over the map, after Confirm: the picked place with "Change", then house (required),
 * building/street, landmark, Home / Work / Other, city and pincode. Save stays above the keyboard
 * (it sits outside the scroll), and a focused field is scrolled into view once the keyboard is up.
 */
export function DetailsSheet({ spot, form, pincodeLocked, onForm, edit, onChangeSpot, onSaved, onSaving, bottomInset }: Props) {
    const [problem, setProblem] = useState<{ field: DetailsField | null; message: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [keyboardUp, setKeyboardUp] = useState(false);
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    const fieldY = useRef<Partial<Record<DetailsField, number>>>({});
    const focused = useRef<DetailsField | null>(null);
    const inputs = useRef<Partial<Record<DetailsField, ComponentRef<typeof TextInput> | null>>>({});

    const reveal = (field: DetailsField | null) => {
        const y = field ? fieldY.current[field] : undefined;
        if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - Space[2]), animated: true });
    };

    useEffect(() => {
        const show = Keyboard.addListener('keyboardDidShow', () => {
            setKeyboardUp(true);
            // The sheet just got shorter: bring the field being typed in back into view.
            reveal(focused.current);
        });
        const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
        return () => {
            show.remove();
            hide.remove();
        };
    }, []);

    const focusField = (name: DetailsField) => inputs.current[name]?.focus();

    const set = <K extends keyof DetailsForm>(key: K, value: DetailsForm[K]) => {
        if (problem && problem.field === key) setProblem(null);
        onForm({ ...form, [key]: value });
    };

    async function save() {
        if (saving) return;
        const invalid = validateDetails(form);
        if (invalid) {
            setProblem(invalid);
            inputs.current[invalid.field]?.focus();
            reveal(invalid.field);
            return;
        }
        setProblem(null);
        setSaving(true);
        onSaving?.(true);
        try {
            const input = toAddressInput(form, spot);
            const saved = edit ? await addressApi.update(edit.id, input) : await addressApi.add(input);
            onSaved(saved);
        } catch (e) {
            setProblem({ field: null, message: friendlyError(e, 'We could not save this address. Please try again.') });
        } finally {
            setSaving(false);
            onSaving?.(false);
        }
    }

    const { title, detail } = splitPlace(spot.place.formattedAddress);
    const placeTitle = title || spot.place.city || 'Pinned location';
    const placeDetail = detail || [spot.place.city, spot.place.pincode].filter(Boolean).join(' - ');

    const field = (name: DetailsField, label: string, props: TextInputProps & { optional?: boolean; locked?: boolean; next?: DetailsField }) => {
        const { optional, locked, next, ...input } = props;
        const bad = problem?.field === name;
        return (
            <View onLayout={(e) => (fieldY.current[name] = e.nativeEvent.layout.y)} style={styles.field}>
                <Text style={styles.label}>
                    {label}
                    {optional ? <Text style={styles.optional}> (optional)</Text> : null}
                </Text>
                <View style={styles.inputRow}>
                    <TextInput
                        ref={(el) => {
                            inputs.current[name] = el;
                        }}
                        style={[styles.input, bad && styles.inputBad, locked && styles.inputLocked]}
                        value={form[name]}
                        onChangeText={(text) => set(name, text)}
                        onFocus={() => {
                            focused.current = name;
                            reveal(name);
                        }}
                        editable={!locked && !saving}
                        placeholderTextColor={Colors.inkSubtle}
                        accessibilityLabel={label}
                        aria-invalid={bad}
                        onSubmitEditing={next ? () => focusField(next) : undefined}
                        {...input}
                    />
                    {locked ? <Lock size={16} color={Colors.inkSubtle} style={styles.lock} /> : null}
                </View>
                {bad ? (
                    <Text style={styles.error} accessibilityLiveRegion="polite">
                        {problem.message}
                    </Text>
                ) : null}
            </View>
        );
    };

    return (
        <KeyboardAvoidingView behavior="padding" style={styles.overlay} pointerEvents="box-none">
            <View style={styles.sheet}>
                <View style={styles.handle} />
                <View style={styles.place}>
                    <MapPin size={20} color={Colors.primary} />
                    <View style={styles.placeText}>
                        <Text style={styles.placeTitle} numberOfLines={1}>
                            {placeTitle}
                        </Text>
                        {placeDetail && placeDetail !== placeTitle ? (
                            <Text style={styles.placeDetail} numberOfLines={2}>
                                {placeDetail}
                            </Text>
                        ) : null}
                    </View>
                    <Pressable
                        onPress={onChangeSpot}
                        disabled={saving}
                        hitSlop={8}
                        style={styles.change}
                        accessibilityRole="button"
                        accessibilityLabel="Change the location on the map">
                        <Text style={styles.changeText}>Change</Text>
                    </Pressable>
                </View>

                <ScrollView
                    ref={scroll}
                    style={styles.scroll}
                    contentContainerStyle={styles.content}
                    keyboardShouldPersistTaps="handled">
                    <Text style={styles.heading} accessibilityRole="header">
                        {edit ? 'Edit address details' : 'Add address details'}
                    </Text>
                    {field('house', 'House / flat / floor', {
                        placeholder: 'For example, Flat 302, 3rd floor',
                        maxLength: LIMITS.house,
                        returnKeyType: 'next',
                        submitBehavior: 'submit',
                        next: 'street',
                    })}
                    {field('street', 'Building / street', {
                        optional: true,
                        placeholder: 'For example, Green Apartments, MG Road',
                        maxLength: LIMITS.street,
                        returnKeyType: 'next',
                        submitBehavior: 'submit',
                        next: 'landmark',
                    })}
                    {field('landmark', 'Landmark', {
                        optional: true,
                        placeholder: 'For example, Near City Mall',
                        maxLength: LIMITS.landmark,
                        returnKeyType: 'done',
                    })}

                    <View style={styles.field}>
                        <Text style={styles.label} nativeID="address-label-title">
                            Save as
                        </Text>
                        <View style={styles.chips} accessibilityRole="radiogroup" aria-labelledby="address-label-title">
                            {ADDRESS_LABELS.map((label) => {
                                const Icon = LABEL_ICONS[label];
                                const on = form.label === label;
                                return (
                                    <Pressable
                                        key={label}
                                        onPress={() => set('label', on ? null : label)}
                                        disabled={saving}
                                        style={[styles.chip, on && styles.chipOn]}
                                        accessibilityRole="radio"
                                        accessibilityLabel={label}
                                        accessibilityState={{ checked: on }}
                                        aria-checked={on}>
                                        <Icon size={16} color={on ? Colors.primary : Colors.inkMuted} />
                                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
                                    </Pressable>
                                );
                            })}
                        </View>
                    </View>

                    <View style={styles.row}>
                        <View style={styles.grow}>{field('city', 'City', { placeholder: 'City', autoCapitalize: 'words' })}</View>
                        <View style={styles.grow}>
                            {field('pincode', 'Pincode', {
                                locked: pincodeLocked,
                                placeholder: '6 digits',
                                keyboardType: 'number-pad',
                                maxLength: 6,
                                onChangeText: (text) => set('pincode', text.replace(/\D/g, '')),
                                accessibilityHint: pincodeLocked ? 'Found from the map; move the pin to change it' : undefined,
                            })}
                        </View>
                    </View>
                </ScrollView>

                <View style={[styles.footer, { paddingBottom: Space[3] + (keyboardUp ? 0 : bottomInset) }]}>
                    {problem && !problem.field ? <Notice tone="error">{problem.message}</Notice> : null}
                    <ActionButton label="Save address" busyLabel="Saving" busy={saving} onPress={() => void save()} />
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    overlay: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
    sheet: {
        maxHeight: '88%',
        borderTopLeftRadius: Radius.xl,
        borderTopRightRadius: Radius.xl,
        backgroundColor: Colors.surface,
        ...Shadow.raised,
    },
    handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: Radius.full, backgroundColor: Colors.border, marginTop: Space[2] },
    place: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[3],
        paddingHorizontal: Space[4],
        paddingVertical: Space[3],
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.border,
    },
    placeText: { flex: 1 },
    placeTitle: { ...Type.bodyStrong, fontFamily: Fonts.semibold, color: Colors.ink },
    placeDetail: { ...Type.small, color: Colors.inkMuted },
    change: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Space[2] },
    changeText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
    scroll: { flexGrow: 0, flexShrink: 1 },
    content: { paddingHorizontal: Space[4], paddingTop: Space[3], paddingBottom: Space[2], gap: Space[3] },
    heading: { ...Type.titleSm, color: Colors.ink },
    field: { gap: Space[1] },
    label: { ...Type.small, fontFamily: Fonts.medium, color: Colors.ink },
    optional: { ...Type.small, color: Colors.inkSubtle },
    inputRow: { justifyContent: 'center' },
    input: {
        ...Type.body,
        minHeight: 48,
        paddingHorizontal: Space[3],
        paddingVertical: Space[2],
        borderWidth: 1,
        borderColor: Colors.borderStrong,
        borderRadius: Radius.md,
        color: Colors.ink,
    },
    inputBad: { borderColor: Colors.dangerInk },
    inputLocked: { backgroundColor: Colors.surfaceMuted, color: Colors.inkMuted, paddingRight: Space[8] },
    lock: { position: 'absolute', right: Space[3] },
    error: { ...Type.small, color: Colors.dangerInk },
    chips: { flexDirection: 'row', gap: Space[2] },
    chip: {
        minHeight: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[1],
        paddingHorizontal: Space[3],
        borderRadius: Radius.full,
        borderWidth: 1,
        borderColor: Colors.borderStrong,
    },
    chipOn: { borderColor: Colors.primary, backgroundColor: Colors.primarySoft },
    chipText: { ...Type.small, color: Colors.inkMuted },
    chipTextOn: { fontFamily: Fonts.semibold, color: Colors.primary },
    row: { flexDirection: 'row', gap: Space[3] },
    grow: { flex: 1 },
    footer: {
        gap: Space[2],
        paddingHorizontal: Space[4],
        paddingTop: Space[3],
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.border,
        backgroundColor: Colors.surface,
    },
});
