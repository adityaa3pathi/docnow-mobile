import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { PROVIDER_DEFAULT, type Details, type Region } from 'react-native-maps';

import { DEFAULT_DELTA } from '@/lib/checkout/address';
import type { Point } from '@/lib/checkout/pick-request';

interface Props {
    /** Where the map should sit. Changing it (locate me, a search pick) glides the map there. */
    centre: Point;
    /**
     * The map started moving, by a finger or a glide. `byHand` is false when Google Maps says the
     * move was not a gesture (a glide, the first layout); Apple Maps doesn't say, so it is true there.
     */
    onMoveStart: (byHand: boolean) => void;
    /** The map came to rest with this point under the pin. */
    onMoveEnd: (point: Point) => void;
    /** Draw the blue "you are here" dot; only once location access is granted. */
    showsUser?: boolean;
}

const SAME = 1e-5;
/** Android's first-layout settle lands near, not exactly on, the initial region. */
const FIRST = 1e-4;
const same = (a: Point, b: Point) => Math.abs(a.latitude - b.latitude) < SAME && Math.abs(a.longitude - b.longitude) < SAME;

/**
 * The map fills its box and moves under a fixed pin, the way delivery apps place a pin: no precise
 * dragging of a marker. The only file that loads react-native-maps.
 */
export function FullMap({ centre, onMoveStart, onMoveEnd, showsUser = false }: Props) {
    const map = useRef<MapView | null>(null);
    const shown = useRef<Point>(centre);
    const moving = useRef(false);
    const laidOut = useRef(false);

    useEffect(() => {
        if (same(shown.current, centre)) return;
        shown.current = centre;
        map.current?.animateToRegion({ ...centre, latitudeDelta: DEFAULT_DELTA / 4, longitudeDelta: DEFAULT_DELTA / 4 }, 450);
    }, [centre]);

    function changing(_region: Region, details?: Details) {
        if (moving.current) return;
        moving.current = true;
        onMoveStart(details?.isGesture !== false);
    }

    function settled(region: Region) {
        const point = { latitude: region.latitude, longitude: region.longitude };
        const wasMoving = moving.current;
        moving.current = false;
        // Android reports the first layout as a move: ignore it when it stays (about) where we put the map.
        const first = !laidOut.current;
        laidOut.current = true;
        const close = Math.abs(shown.current.latitude - point.latitude) < FIRST && Math.abs(shown.current.longitude - point.longitude) < FIRST;
        if ((first && close) || (!wasMoving && same(shown.current, point))) {
            if (wasMoving) onMoveEnd(shown.current);
            return;
        }
        shown.current = point;
        onMoveEnd(point);
    }

    return (
        <MapView
            ref={map}
            style={StyleSheet.absoluteFill}
            provider={PROVIDER_DEFAULT}
            // The app is light-only; a dark map under the screen's dark status bar hid the clock.
            userInterfaceStyle="light"
            initialRegion={{ ...centre, latitudeDelta: DEFAULT_DELTA / 4, longitudeDelta: DEFAULT_DELTA / 4 }}
            onRegionChange={changing}
            onRegionChangeComplete={settled}
            showsUserLocation={showsUser}
            showsMyLocationButton={false}
            toolbarEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            accessibilityLabel="Map. Move the map to put the pin on your building."
        />
    );
}
