import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { onlineManager } from '@tanstack/react-query';
import { ArrowLeft, LocateFixed } from 'lucide-react-native';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Shadow, Space } from '@/constants/theme';
import { DEFAULT_CENTRE, placeFromServer, type PickedPlace } from '@/lib/checkout/address';
import type { FoundPlace } from '@/lib/checkout/api';
import { currentPosition, turnOnGps } from '@/lib/checkout/location';
import { cancelPick, finishPick, openPick, type PickedSpot, type Point } from '@/lib/checkout/pick-request';
import type { SavedAddress } from '@/lib/checkout/types';
import { formFor, type DetailsForm } from '@/lib/location/address-details';
import { canConfirm } from '@/lib/checkout/pin';
import { searchPlace } from '@/lib/location/search-request';

import { CentrePin } from './centre-pin';
import { DetailsSheet } from './details-sheet';
import { FullMap } from './full-map';
import { MapNotice, type MapProblem } from './map-notice';
import { PinCard } from './pin-card';
import { SearchPill } from './search-pill';
import { usePinPlace } from './use-pin-place';

/** A glide we started ends within this of its target; its name is already known. */
const NEAR = 1e-4;
const near = (a: Point, b: Point) => Math.abs(a.latitude - b.latitude) < NEAR && Math.abs(a.longitude - b.longitude) < NEAR;

const subscribeOnline = (notify: () => void) => onlineManager.subscribe(notify);
const isOnline = () => onlineManager.isOnline();

/**
 * Full-screen pin picker: the map edge to edge under a fixed pin, back and locate-me floating on
 * top, and a card with the spot's name and whether we collect there. Opened with `pickLocation()`.
 */
export function LocationPickerScreen() {
    const insets = useSafeAreaInsets();
    const [request] = useState(() => openPick());
    const start = request?.start;
    const [centre, setCentre] = useState<Point>(() => start?.point ?? DEFAULT_CENTRE);
    const [lifted, setLifted] = useState(false);
    const [problem, setProblem] = useState<Exclude<MapProblem, { kind: 'offline' }> | null>(null);
    const [locating, setLocating] = useState(false);
    const [located, setLocated] = useState(false);
    const online = useSyncExternalStore(subscribeOnline, isOnline);
    const { lookup, lookAt, hold, retry } = usePinPlace();
    // Where the pin is now (the map's resting point); centre is only where we last sent the map.
    const [here, setHere] = useState<Point>(centre);
    // The same, for code that runs after an await (locate's ending).
    const hereNow = useRef<Point>(centre);
    /** Something has been named on this screen, so a failed opening locate leaves the card alone. */
    const asked = useRef(false);
    const expected = useRef<{ point: Point; known?: PickedPlace | null } | null>(null);
    const toSettings = useRef(false);
    const finding = useRef(false);
    const searching = useRef(false);
    const alive = useRef(false);
    /** Opened by addAddress()/editAddress(): Confirm leads to the details step instead of answering. */
    const withDetails = Boolean(start?.details);
    const edit = start?.details?.edit ?? null;
    const [details, setDetails] = useState<{ spot: Omit<PickedSpot, 'saved'>; pincodeLocked: boolean } | null>(null);
    /** What was typed, kept when the person goes back to the map and confirms another spot. */
    const [draft, setDraft] = useState<DetailsForm | null>(null);
    /** A save is on its way: the sheet can't be closed, or the saved address would be lost. */
    const [saving, setSaving] = useState(false);
    /** The pincode on the last details step came from the map (so it belongs to that spot only). */
    const lastLocked = useRef(false);

    /**
     * Moves the map ourselves (locate me, a search pick) and names the spot once. The glide that
     * follows doesn't name it again; when the map is already there no glide happens at all.
     */
    function moveTo(point: Point, known?: PickedPlace | null) {
        expected.current = near(hereNow.current, point) ? null : { point, known };
        hereNow.current = point;
        setHere(point);
        setCentre(point);
        name(point, known);
    }

    function name(point: Point, known?: PickedPlace | null) {
        asked.current = true;
        lookAt(point, known);
    }

    async function locate(opening = false) {
        if (finding.current) return;
        finding.current = true;
        setLocating(true);
        const result = await currentPosition();
        finding.current = false;
        if (!alive.current) return;
        setLocating(false);
        if (result.kind === 'position') {
            setProblem(null);
            setLocated(true);
            moveTo(result.position);
            return;
        }
        setProblem(result);
        // Nothing named yet (a search pick or drag meanwhile keeps its name): name the spot under the
        // pin so the card isn't stuck loading.
        if (opening && !asked.current) name(hereNow.current);
    }

    async function ask() {
        if (problem?.kind === 'gps-off') {
            // iOS has no "turn on location" dialog: Settings is the only way.
            if (Platform.OS === 'ios') return openSettings();
            if (!(await turnOnGps())) return;
        }
        void locate();
    }

    function openSettings() {
        toSettings.current = true;
        void Linking.openSettings();
    }

    const open = useEffectEvent(() => {
        if (start?.point) name(start.point, start.place);
        else void locate(true);
    });
    useEffect(() => {
        const t = setTimeout(open, 0);
        return () => clearTimeout(t);
    }, []);

    // Back from Settings (or the GPS toggle in the shade): try again quietly.
    const resumed = useEffectEvent(() => {
        if (!toSettings.current && problem?.kind !== 'gps-off') return;
        toSettings.current = false;
        if (problem) void locate();
    });
    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => state === 'active' && resumed());
        return () => sub.remove();
    }, []);

    const backOnline = useEffectEvent(() => {
        if (lookup.phase === 'offline') retry();
    });
    useEffect(() => {
        if (online) backOnline();
    }, [online]);

    // Leaving without confirming answers the opener with null. Deferred, so React's dev-mode
    // unmount-remount check doesn't cancel the request.
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            setTimeout(() => {
                if (!alive.current) cancelPick(request);
            }, 0);
        };
    }, [request]);

    function moveStart() {
        setLifted(true);
        // Our own glide keeps the lookup moveTo started; a finger drag drops it.
        if (!expected.current) hold();
    }

    function moveEnd(point: Point) {
        setLifted(false);
        hereNow.current = point;
        setHere(point);
        const glide = expected.current;
        expected.current = null;
        if (glide && near(glide.point, point)) return;
        name(point);
    }

    function found(place: FoundPlace) {
        moveTo({ latitude: place.latitude, longitude: place.longitude }, placeFromServer(place));
    }

    /** The full-screen search; a pick moves the map there with its name already known. */
    async function openSearch() {
        // A double tap must not stack two search pages.
        if (searching.current) return;
        searching.current = true;
        const picked = await searchPlace({ near: hereNow.current });
        searching.current = false;
        if (picked && alive.current) found(picked.place);
    }

    function confirm() {
        if (locating || !canConfirm(lookup)) return;
        const place = lookup.phase === 'named' ? lookup.place : { formattedAddress: '', city: '', pincode: '' };
        // Only answer the request this screen was opened for (none if reached by a stale link).
        if (withDetails) {
            const fresh = formFor(place, edit);
            // House, street, landmark and label stay as typed. City and pincode follow the new spot when
            // it has them; a typed one is kept, but a pincode the old spot locked in is not.
            const pincode = place.pincode || (lastLocked.current ? fresh.form.pincode : draft?.pincode || fresh.form.pincode);
            setDraft(draft ? { ...draft, city: place.city || draft.city, pincode } : fresh.form);
            lastLocked.current = fresh.pincodeLocked;
            setDetails({ spot: { ...here, place }, pincodeLocked: fresh.pincodeLocked });
            return;
        }
        if (request && request === openPick()) finishPick({ ...here, place });
        router.back();
    }

    function saved(address: SavedAddress) {
        if (!details) return;
        if (request && request === openPick()) finishPick({ ...details.spot, saved: address });
        router.back();
    }

    // Android back on the details step returns to the map, as "Change" does.
    const sheetOpen = details !== null;
    useEffect(() => {
        if (!sheetOpen) return;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (!saving) setDetails(null);
            return true;
        });
        return () => sub.remove();
    }, [sheetOpen, saving]);

    const shownProblem: MapProblem | null = online ? problem : { kind: 'offline' };

    return (
        <View style={styles.screen}>
            <StatusBar style="dark" />
            <View style={styles.mapArea}>
                <FullMap centre={centre} onMoveStart={moveStart} onMoveEnd={moveEnd} showsUser={located} />
                <CentrePin lifted={lifted} />

                <View style={[styles.top, { top: insets.top + Space[2] }]} pointerEvents="box-none">
                    <View style={styles.topRow}>
                        <Pressable
                            onPress={() => router.back()}
                            style={({ pressed }) => [styles.round, pressed && styles.pressed]}
                            hitSlop={6}
                            accessibilityRole="button"
                            accessibilityLabel="Back">
                            <ArrowLeft size={22} color={Colors.ink} />
                        </Pressable>
                        <View style={styles.search}>
                            <SearchPill raised onPress={() => void openSearch()} />
                        </View>
                    </View>
                    {shownProblem ? <MapNotice problem={shownProblem} onAsk={() => void ask()} onOpenSettings={openSettings} /> : null}
                </View>

                <Pressable
                    onPress={() => void locate()}
                    disabled={locating}
                    style={({ pressed }) => [styles.round, styles.locate, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Use my current location"
                    accessibilityState={{ busy: locating, disabled: locating }}>
                    {locating ? <ActivityIndicator color={Colors.primary} /> : <LocateFixed size={22} color={Colors.primary} />}
                </Pressable>
            </View>
            {details && draft ? (
                <>
                    <Pressable
                        style={styles.backdrop}
                        onPress={() => setDetails(null)}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel="Back to the map"
                    />
                    <DetailsSheet
                        spot={details.spot}
                        form={draft}
                        pincodeLocked={details.pincodeLocked}
                        onForm={setDraft}
                        edit={edit}
                        onChangeSpot={() => setDetails(null)}
                        onSaved={saved}
                        onSaving={setSaving}
                        bottomInset={insets.bottom}
                    />
                </>
            ) : (
                <PinCard lookup={lookup} finding={locating} onConfirm={confirm} onRetry={retry} bottomInset={insets.bottom} />
            )}
        </View>
    );
}

const ROUND = 44;

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: Colors.surface },
    mapArea: { flex: 1 },
    top: { position: 'absolute', left: Space[4], right: Space[4], gap: Space[2] },
    topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Space[2] },
    search: { flex: 1 },
    round: {
        width: ROUND,
        height: ROUND,
        borderRadius: Radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.surface,
        ...Shadow.raised,
    },
    pressed: { backgroundColor: Colors.surfaceMuted },
    locate: { position: 'absolute', right: Space[4], bottom: Radius.xl + Space[4] },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(31,26,43,0.35)' },
});
