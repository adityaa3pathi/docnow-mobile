import { useEffect, useRef, useState } from 'react';

import type { RouteRequest } from '@/lib/location/route-request';

/**
 * The request this screen was opened for. Leaving without answering settles it with `onLeave()`'s
 * answer, or null. Deferred, so React's dev-mode unmount-remount check doesn't settle the request.
 */
export function useRouteRequest<Start, Result>(route: RouteRequest<Start, Result>, onLeave?: () => Result | null) {
    const [request] = useState(() => route.current());
    const alive = useRef(false);
    const leave = useRef(onLeave);
    useEffect(() => {
        leave.current = onLeave;
    });
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            setTimeout(() => {
                if (alive.current) return;
                const last = leave.current?.() ?? null;
                if (last) route.answer(request, last);
                else route.cancel(request);
            }, 0);
        };
    }, [route, request]);
    return request;
}
