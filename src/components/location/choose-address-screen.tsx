import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { ChevronRight, LocateFixed } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddressSheet } from '@/components/checkout/address-sheet';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { Notice } from '@/components/doctor/ui';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { readDefaultAddressId, saveDefaultAddressId } from '@/lib/account/store';
import { addressLabel, placeFromServer } from '@/lib/checkout/address';
import { addresses as addressApi, location as locationApi, type FoundPlace, type PlaceSuggestion } from '@/lib/checkout/api';
import { quietPosition } from '@/lib/checkout/location';
import { pickLocation, type PickedSpot } from '@/lib/checkout/pick-request';
import type { SavedAddress } from '@/lib/checkout/types';
import { friendlyError } from '@/lib/consult/api';
import { addressService, usable } from '@/lib/location/address-check';
import { chooseRequest } from '@/lib/location/choose-request';
import { distanceLabel } from '@/lib/location/distance';
import { readRecent, rememberSearch } from '@/lib/location/recent-searches-store';
import { searchPlace } from '@/lib/location/search-request';

import { AddressCard, AddressMenu } from './address-card';
import { RECENT_KEY } from './place-search-screen';
import { SearchPill } from './search-pill';
import { SuggestionRow } from './suggestion-row';
import { useRouteRequest } from './use-route-request';

/** The same lists the cart, Profile and Home read, so a change here shows everywhere. */
const LIST_KEYS = [['checkout', 'addresses'], ['profile', 'addresses'], ['account', 'default-address']] as const;
const HERE_KEY = ['location', 'here'] as const;

type Sheet = { address: SavedAddress } | { spot: PickedSpot } | null;

/**
 * Choose where the sample is collected, opened with `chooseAddress()`: search, the current
 * location, saved addresses and recent searches. Only the tapped address is checked with the lab
 * partner; a new spot goes through the map and the details step, then answers the opener.
 */
export function ChooseAddressScreen() {
    const insets = useSafeAreaInsets();
    const queryClient = useQueryClient();
    /** The selected address was edited (new id): leaving answers with it, so the opener follows. */
    const replaced = useRef<SavedAddress | null>(null);
    const request = useRouteRequest(chooseRequest, () => replaced.current);
    const [selectedId, setSelectedId] = useState(request?.start.selectedId ?? null);
    const [checking, setChecking] = useState<string | null>(null);
    const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
    const [menu, setMenu] = useState<SavedAddress | null>(null);
    const [sheet, setSheet] = useState<Sheet>(null);
    const [problem, setProblem] = useState('');
    const [opening, setOpening] = useState(false);
    const busy = useRef(false);
    const done = useRef(false);

    const list = useQuery({ queryKey: LIST_KEYS[0], queryFn: addressApi.list });
    const here = useQuery({ queryKey: HERE_KEY, queryFn: quietPosition, staleTime: 60_000 });
    const recent = useQuery({ queryKey: RECENT_KEY, queryFn: readRecent, staleTime: Infinity });

    const refresh = () => LIST_KEYS.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));

    const remove = useMutation({
        mutationFn: (id: string) => addressApi.remove(id),
        onSuccess: () => {
            setProblem('');
            refresh();
        },
        // The server refuses to delete the only saved address, and says so.
        onError: (error) => setProblem(friendlyError(error, 'Could not delete this address. Please try again.')),
    });

    function answer(address: SavedAddress) {
        if (done.current) return;
        done.current = true;
        chooseRequest.answer(request, address);
        router.back();
    }

    /** Runs one flow at a time: a double tap must not open two maps or two searches. */
    async function once(flow: () => Promise<void>) {
        if (busy.current) return;
        busy.current = true;
        setProblem('');
        try {
            await flow();
        } finally {
            busy.current = false;
        }
    }

    const pickSaved = (address: SavedAddress) =>
        once(async () => {
            setChecking(address.id);
            const service = await addressService(address);
            setChecking(null);
            if (!usable(service)) {
                setRefused((old) => new Set(old).add(address.id));
                return;
            }
            answer(address);
        });

    /** The map, then the details step; the saved address answers the opener. */
    async function newSpot(start: Parameters<typeof pickLocation>[0]) {
        const spot = await pickLocation(start);
        if (spot) setSheet({ spot });
    }

    const addCurrent = () => once(() => newSpot({}));

    const openFound = (place: FoundPlace) =>
        newSpot({ point: { latitude: place.latitude, longitude: place.longitude }, place: placeFromServer(place) });

    const search = () =>
        once(async () => {
            const picked = await searchPlace({ near: here.data });
            if (picked) await openFound(picked.place);
        });

    const openRecent = (s: PlaceSuggestion) =>
        once(async () => {
            setOpening(true);
            try {
                const place = await locationApi.place(s.placeId, randomUUID());
                queryClient.setQueryData(RECENT_KEY, await rememberSearch(s));
                setOpening(false);
                await openFound(place);
            } catch {
                setProblem('Could not open that place. Search for it again, or use your current location.');
            } finally {
                setOpening(false);
            }
        });

    function edit(address: SavedAddress) {
        setMenu(null);
        setProblem('');
        setSheet({ address });
    }

    function confirmDelete(address: SavedAddress) {
        setMenu(null);
        Alert.alert('Delete this address?', addressLabel(address), [
            { text: 'Keep', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(address.id) },
        ]);
    }

    async function saved(address: SavedAddress) {
        refresh();
        if (sheet && 'address' in sheet) {
            // Editing replaces the row with a new id: the marks that pointed at the old one follow it.
            const old = sheet.address.id;
            if (selectedId === old) {
                setSelectedId(address.id);
                replaced.current = address;
            }
            if ((await readDefaultAddressId().catch(() => null)) === old) await saveDefaultAddressId(address.id).catch(() => undefined);
            return;
        }
        answer(address);
    }

    // Soft-deleted rows (an edit replaces its row) are never offered, as on the old sheet.
    const addresses = (list.data ?? []).filter((a) => !(a as { isDeleted?: boolean }).isDeleted);
    const recents = recent.data ?? [];
    const locked = Boolean(checking) || opening || remove.isPending;

    return (
        <View style={styles.flex}>
            <ScrollView style={styles.flex} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space[6] }]} keyboardShouldPersistTaps="handled">
                <SearchPill onPress={() => void search()} />

                <Pressable
                    onPress={() => void addCurrent()}
                    disabled={locked}
                    style={({ pressed }) => [styles.current, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Use current location">
                    <LocateFixed size={20} color={Colors.primary} />
                    <View style={styles.grow}>
                        <Text style={styles.currentTitle}>Use current location</Text>
                        <Text style={styles.currentSub}>Find me on the map and add the address</Text>
                    </View>
                    <ChevronRight size={18} color={Colors.inkSubtle} />
                </Pressable>

                {problem ? <Notice tone="error">{problem}</Notice> : null}

                <Text style={styles.heading} accessibilityRole="header">
                    Saved addresses
                </Text>
                {list.isLoading ? (
                    <LoadingBlock label="Loading your addresses" />
                ) : list.error ? (
                    <ErrorState message={friendlyError(list.error)} onRetry={() => void list.refetch()} />
                ) : addresses.length ? (
                    addresses.map((address) => (
                        <AddressCard
                            key={address.id}
                            address={address}
                            distance={distanceLabel(here.data, address)}
                            selected={address.id === selectedId}
                            checking={checking === address.id || (remove.isPending && remove.variables === address.id)}
                            refused={refused.has(address.id)}
                            disabled={locked}
                            onPress={() => void pickSaved(address)}
                            onMenu={() => setMenu(address)}
                        />
                    ))
                ) : (
                    <Text style={styles.empty}>No saved addresses yet. Search, or use your current location, to add one.</Text>
                )}

                {recents.length ? (
                    <>
                        <Text style={styles.heading} accessibilityRole="header">
                            Recent searches
                        </Text>
                        <View style={styles.recents}>
                            {recents.map((s) => (
                                <SuggestionRow key={s.placeId} suggestion={s} recent disabled={locked} onPress={() => void openRecent(s)} />
                            ))}
                        </View>
                    </>
                ) : null}
            </ScrollView>

            <AddressMenu address={menu} onEdit={edit} onDelete={confirmDelete} onClose={() => setMenu(null)} />

            {sheet ? (
                <AddressSheet
                    address={'address' in sheet ? sheet.address : null}
                    spot={'spot' in sheet ? sheet.spot : null}
                    onClose={() => setSheet(null)}
                    onSaved={(address) => void saved(address)}
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1, backgroundColor: Colors.surfaceSubtle },
    grow: { flex: 1 },
    content: { padding: Space[4], gap: Space[3] },
    current: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[3],
        paddingHorizontal: Space[4],
        paddingVertical: Space[3],
        borderRadius: Radius.lg,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.surface,
    },
    pressed: { backgroundColor: Colors.surfaceMuted },
    currentTitle: { ...Type.bodyStrong, fontFamily: Fonts.semibold, color: Colors.primary },
    currentSub: { ...Type.small, color: Colors.inkMuted },
    heading: { ...Type.caption, color: Colors.inkSubtle, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: Space[2] },
    empty: { ...Type.small, color: Colors.inkMuted },
    recents: { paddingHorizontal: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
});
