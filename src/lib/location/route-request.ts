/**
 * A route that answers whoever opened it. A route can't return a value, so the opener awaits
 * `open()` and the screen settles it: with its answer, or with null when the person backs out
 * (the screen cancels its own request when it unmounts). Only one request per route is open.
 */
import { router, type Href } from 'expo-router';

export interface Request<Start, Result> {
    start: Start;
    resolve: (result: Result | null) => void;
}

export interface RouteRequest<Start, Result> {
    open: (start: Start) => Promise<Result | null>;
    /** The open request, for the screen to read `start` from; null when reached some other way. */
    current: () => Readonly<Request<Start, Result>> | null;
    /** Answers null, but only if `request` is still the open one: a closing screen never cancels a newer open. */
    cancel: (request: Readonly<Request<Start, Result>> | null) => void;
    /** Settles the open request once; later calls do nothing. */
    finish: (result: Result | null) => void;
    /** Settles `request` with `result` only if it is still the open one (none if reached by a stale link). */
    answer: (request: Readonly<Request<Start, Result>> | null, result: Result) => void;
}

export function routeRequest<Start, Result>(path: Href): RouteRequest<Start, Result> {
    let pending: Request<Start, Result> | null = null;

    const finish = (result: Result | null) => {
        const open = pending;
        pending = null;
        open?.resolve(result);
    };

    return {
        open(start) {
            // A second open (double tap) cancels the first, so no opener waits forever.
            pending?.resolve(null);
            return new Promise((resolve) => {
                pending = { start, resolve };
                router.push(path);
            });
        },
        current: () => pending,
        cancel(request) {
            if (request && request === pending) finish(null);
        },
        finish,
        answer(request, result) {
            if (request && request === pending) finish(result);
        },
    };
}
