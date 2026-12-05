import { useEffect, useState } from 'react';

import type { RouteRequest } from '@/lib/location/route-request';

/**
 * The request this screen was opened for. Leaving without answering settles it with null. The
 * cancel is deferred, so React's dev-mode unmount-remount check doesn't cancel the request.
 */
export function useRouteRequest<Start, Result>(route: RouteRequest<Start, Result>) {
    const [request] = useState(() => route.current());
    useEffect(() => {
        let alive = true;
        return () => {
            alive = false;
            setTimeout(() => {
                if (!alive) route.cancel(request);
            }, 0);
        };
    }, [route, request]);
    return request;
}
