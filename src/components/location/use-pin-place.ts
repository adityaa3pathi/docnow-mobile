import { onlineManager } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { location as locationApi } from '@/lib/checkout/api';
import { isPincode, readServiceability, type PickedPlace } from '@/lib/checkout/address';
import { describePosition } from '@/lib/checkout/location';
import { PIN_LOADING, PIN_LOOKUP_DELAY_MS, type PinLookup } from '@/lib/checkout/pin';
import type { Point } from '@/lib/checkout/pick-request';

/**
 * Names the pinned spot and asks the lab partner about it, 300 ms after the pin comes to rest.
 * Only the newest spot's answer is shown: a slow reply for an older spot is dropped.
 */
export function usePinPlace() {
    const [lookup, setLookup] = useState<PinLookup>(PIN_LOADING);
    const run = useRef(0);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const last = useRef<{ point: Point; known?: PickedPlace | null } | null>(null);

    const stop = useCallback(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        return ++run.current;
    }, []);

    const resolve = useCallback(async (mine: number, point: Point, known?: PickedPlace | null) => {
        if (!onlineManager.isOnline()) {
            setLookup({ phase: 'offline' });
            return;
        }
        const place = known ?? (await describePosition(point));
        if (mine !== run.current) return;
        if (!place) {
            setLookup({ phase: 'unnamed' });
            return;
        }
        if (!isPincode(place.pincode)) {
            setLookup({ phase: 'named', place, service: 'no-pincode' });
            return;
        }
        try {
            const reply = await locationApi.serviceability(String(point.latitude), String(point.longitude), place.pincode);
            if (mine === run.current) setLookup({ phase: 'named', place, service: readServiceability(reply) === 'yes' ? 'yes' : 'no' });
        } catch {
            if (mine === run.current) setLookup({ phase: 'named', place, service: 'error' });
        }
    }, []);

    /** The pin came to rest here. `known` is a search pick that already carries its name. */
    const lookAt = useCallback(
        (point: Point, known?: PickedPlace | null) => {
            const mine = stop();
            last.current = { point, known };
            setLookup(PIN_LOADING);
            timer.current = setTimeout(() => void resolve(mine, point, known), known ? 0 : PIN_LOOKUP_DELAY_MS);
        },
        [resolve, stop],
    );

    /** The pin is moving: drop any answer on its way and show the shimmer. */
    const hold = useCallback(() => {
        stop();
        setLookup(PIN_LOADING);
    }, [stop]);

    const retry = useCallback(() => {
        if (last.current) lookAt(last.current.point, last.current.known);
    }, [lookAt]);

    useEffect(() => () => void stop(), [stop]);

    return { lookup, lookAt, hold, retry };
}
