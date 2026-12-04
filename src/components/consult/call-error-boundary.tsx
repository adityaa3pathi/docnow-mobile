import { Component, type ErrorInfo, type ReactNode } from 'react';

import { ErrorFallback, reportBoundaryError } from '@/components/error-fallback';

/** The part of a LiveKit Room this needs; a fake in tests. */
export interface LeavableRoom {
    disconnect: () => unknown;
}

interface Props {
    /** The call's room, left as soon as anything inside the call crashes. */
    room: LeavableRoom | null;
    /** Runs first, before the room is left: lets the call ignore the disconnect it is about to see. */
    onCrash?: () => void;
    /** Rejoins: the caller gives the call a fresh room. */
    onRetry: () => void;
    /**
     * Closes the call screen. Must not end the consultation on the server: the doctor's normal
     * "leave" can mark the visit complete, which a crash must never do.
     */
    onClose: () => void;
    children: ReactNode;
}

interface State {
    error: unknown;
}

/**
 * Inside a call: a render error leaves the LiveKit room cleanly (camera and microphone off, the
 * other side sees us leave) and shows "Something went wrong" with Retry to rejoin. The consultation
 * itself stays as it is on the server.
 */
export class CallErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: unknown): State {
        return { error: error ?? new Error('Unknown render error') };
    }

    componentDidCatch(error: unknown, info: ErrorInfo) {
        this.props.onCrash?.();
        try {
            const left = this.props.room?.disconnect();
            if (left && typeof (left as Promise<unknown>).catch === 'function') (left as Promise<unknown>).catch(() => {});
        } catch {
            // Already gone.
        }
        reportBoundaryError(error, 'call', info.componentStack ?? undefined);
    }

    private retry = () => {
        this.setState({ error: null });
        this.props.onRetry();
    };

    render() {
        if (this.state.error) {
            return (
                <ErrorFallback
                    error={this.state.error}
                    area="call"
                    report={false}
                    dark
                    body="The call screen stopped working, so you have left the call. Your consultation is still on: tap Retry to rejoin."
                    onRetry={this.retry}
                    secondary={{ label: 'Leave call', onPress: this.props.onClose }}
                />
            );
        }
        return this.props.children;
    }
}
