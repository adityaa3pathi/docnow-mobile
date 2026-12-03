import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router, useRootNavigationState, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { hapticNotify, NotificationFeedbackType } from '@/lib/haptics';
import {
    CHANNEL_IDS,
    channelOf,
    clearPushRegistration,
    configureForegroundHandler,
    deepLinkPath,
    isCampaignChannel,
    pushTarget,
    queryKeysForPush,
    refreshPushToken,
    registerPushToken,
    reportOpened,
    setupNotificationChannels,
    type ChannelId,
    type DeepLinkTarget,
} from '@/lib/notifications';

export interface InAppToast {
    id: string;
    title: string;
    body: string;
    channel: ChannelId | null;
    target: DeepLinkTarget | null;
    /** The push payload, so opening the toast counts a campaign open like a tap does. */
    data: unknown;
}

const TOAST_MS = { call: 12_000, other: 6_000, campaign: 4_000 } as const;
const native = Platform.OS === 'android' || Platform.OS === 'ios';

/**
 * Mounted once in the root layout. Creates channels, registers the push token when permission was
 * already given (it never prompts), shows foreground notifications as an in-app toast, and opens
 * the linked screen when a notification is tapped, including the tap that cold-started the app.
 * Navigation waits until the router is mounted and someone is signed in.
 */
export function useNotifications(userId: string | null) {
    const navReady = Boolean(useRootNavigationState()?.key);
    const pending = useRef<DeepLinkTarget | null>(null);
    const handledResponse = useRef<string | null>(null);
    const [pendingTick, setPendingTick] = useState(0);
    const [toast, setToast] = useState<InAppToast | null>(null);
    const queryClient = useQueryClient();

    const queue = useCallback((target: DeepLinkTarget | null) => {
        if (!target) return;
        pending.current = target;
        setPendingTick((t) => t + 1);
    }, []);

    // Channels and the foreground rule do not need permission, so they are set up straight away.
    useEffect(() => {
        if (!native) return;
        configureForegroundHandler();
        setupNotificationChannels().catch(() => {});
    }, []);

    useEffect(() => {
        if (!native) return;
        if (!userId) {
            void clearPushRegistration();
            return;
        }
        void registerPushToken(userId);
        // Coming back to the app re-sends the token when it is due (at most every 12 h), so the
        // server knows the app is still used even when it is never fully closed.
        // Only a real return from the background counts (iOS also goes inactive → active for
        // Control Centre and system sheets).
        let last = AppState.currentState;
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active' && last === 'background') void refreshPushToken(userId);
            last = state;
        });
        return () => sub.remove();
    }, [userId]);

    useEffect(() => {
        if (!native) return;
        // The server only pushes when something changed, so the screens it is about refetch now.
        const refresh = (data: unknown) => {
            for (const queryKey of queryKeysForPush(data)) void queryClient.invalidateQueries({ queryKey });
        };
        const targetOf = (response: Notifications.NotificationResponse) => {
            const id = response.notification.request.identifier;
            if (handledResponse.current === id) return null;
            handledResponse.current = id;
            const data = response.notification.request.content.data;
            reportOpened(data);
            return pushTarget(data);
        };

        // A tap that launched the app arrives before any listener exists. The navigation effect
        // below runs after this one in the same commit, so it picks the target up.
        const launch = Notifications.getLastNotificationResponse();
        if (launch) {
            pending.current = targetOf(launch) ?? pending.current;
            Notifications.clearLastNotificationResponse();
        }

        const responseSub = Notifications.addNotificationResponseReceivedListener((r) => {
            refresh(r.notification.request.content.data);
            queue(targetOf(r));
        });
        const receivedSub = Notifications.addNotificationReceivedListener((n) => {
            const channel = channelOf(n);
            refresh(n.request.content.data);
            if (channel === CHANNEL_IDS.call) hapticNotify(NotificationFeedbackType.Warning);
            else if (channel === CHANNEL_IDS.clinical) hapticNotify(NotificationFeedbackType.Success);
            setToast({
                id: n.request.identifier,
                title: n.request.content.title ?? 'DocNow',
                body: n.request.content.body ?? '',
                channel,
                target: pushTarget(n.request.content.data),
                data: n.request.content.data,
            });
        });
        return () => {
            responseSub.remove();
            receivedSub.remove();
        };
    }, [queue, queryClient]);

    // Opens the queued screen once the router can navigate and the protected routes exist.
    useEffect(() => {
        const target = pending.current;
        if (!target || !navReady || !userId) return;
        pending.current = null;
        router.push(deepLinkPath(target) as Href);
    }, [navReady, userId, pendingTick]);

    useEffect(() => {
        if (!toast) return;
        const ms = toast.channel === CHANNEL_IDS.call ? TOAST_MS.call : isCampaignChannel(toast.channel) ? TOAST_MS.campaign : TOAST_MS.other;
        const timer = setTimeout(() => setToast(null), ms);
        return () => clearTimeout(timer);
    }, [toast]);

    const dismissToast = useCallback(() => setToast(null), []);
    const openToast = useCallback(() => {
        if (toast) reportOpened(toast.data);
        queue(toast?.target ?? null);
        setToast(null);
    }, [queue, toast]);

    return { toast, dismissToast, openToast };
}
