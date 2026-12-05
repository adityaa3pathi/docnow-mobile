import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';

import { location as locationApi, type FoundPlace, type PlaceSuggestion } from '@/lib/checkout/api';
import type { Point } from '@/lib/checkout/pick-request';

export type { FoundPlace };

export const SEARCH_MIN = 3;
export const SEARCH_DELAY_MS = 350;
const MAX_RESULTS = 5;

/**
 * Google place search through the server, like the website's search box: suggestions 350 ms after
 * the third letter, and `pick` opens the chosen place. One session token covers a search and its
 * pick (Google bills them together); only the newest search's reply is shown.
 */
export function usePlaceSearch(near?: Point | null) {
    const [text, setText] = useState('');
    const [results, setResults] = useState<PlaceSuggestion[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const session = useRef<string>('');
    const run = useRef(0);
    /** The name a pick wrote into the box: showing it must not start a new search. */
    const pickedText = useRef<string | null>(null);
    const nearRef = useRef(near);
    useEffect(() => {
        nearRef.current = near;
    }, [near]);

    function type(value: string) {
        pickedText.current = null;
        setText(value);
        setError('');
        if (value.trim().length < SEARCH_MIN) {
            ++run.current;
            setResults([]);
            setBusy(false);
        }
    }

    useEffect(() => {
        const q = text.trim();
        if (q.length < SEARCH_MIN || text === pickedText.current) return;
        const mine = ++run.current;
        const timer = setTimeout(async () => {
            // A pick since this was typed owns the box now.
            if (mine !== run.current) return;
            session.current ||= randomUUID();
            setBusy(true);
            setError('');
            try {
                const found = await locationApi.search(q, session.current, nearRef.current ?? undefined);
                if (mine === run.current) setResults(found.slice(0, MAX_RESULTS));
            } catch {
                if (mine === run.current) {
                    setResults([]);
                    setError('Search is not working right now. Try again in a moment, or use your current location.');
                }
            } finally {
                if (mine === run.current) setBusy(false);
            }
        }, SEARCH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [text]);

    /** Opens a suggestion (or a recent search); null when it failed or a newer search took over. */
    async function pick(s: PlaceSuggestion): Promise<FoundPlace | null> {
        const mine = ++run.current;
        setBusy(true);
        setError('');
        try {
            const place = await locationApi.place(s.placeId, session.current || randomUUID());
            if (mine !== run.current) return null;
            session.current = '';
            setResults([]);
            pickedText.current = s.title;
            setText(s.title);
            return place;
        } catch {
            if (mine === run.current) setError('Could not open that place. Try another one.');
            return null;
        } finally {
            if (mine === run.current) setBusy(false);
        }
    }

    useEffect(
        () => () => {
            ++run.current;
        },
        [],
    );

    return { text, type, results, busy, error, pick, query: text.trim() };
}
