/**
 * P14: the person's switches for campaign pushes (server `GET/PUT /api/notifications/preferences`).
 * Offers are opt-in and off by default (Apple 4.5.4, DPDP Act); service updates are on unless
 * switched off. The server keeps every change as a consent event, with the screen that asked
 * (`source`) and this app's version.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { api } from '@/lib/api';
import { appVersion } from '@/lib/notifications';
import { USER_KEY_PREFIXES } from '@/lib/storage-keys';

export interface CampaignConsent {
    offers: boolean;
    updates: boolean;
    /** When offers were turned on, ISO; null while off. */
    offersSince: string | null;
}

/** Where the person answered; the server accepts `[a-z0-9-]{1,40}`. */
export type ConsentSource = 'profile' | 'after-order';

export const CAMPAIGN_CONSENT_KEY = ['account', 'campaign-consent'] as const;

export const campaignConsent = {
    get: () => api.get<CampaignConsent>('/api/notifications/preferences').then((r) => r.data),
    save: (change: { offers?: boolean; updates?: boolean }, source: ConsentSource) => {
        const version = appVersion();
        return api
            .put<CampaignConsent>('/api/notifications/preferences', { ...change, source, ...(version ? { appVersion: version } : {}) })
            .then((r) => r.data);
    },
};

// ── The one in-context ask ─────────────────────────────

const ASKED_KEY = (userId: string) => `${USER_KEY_PREFIXES.offersAsked}${userId}`;

/**
 * Offers are asked about once per account on this phone, after an order went through, never on
 * first launch. Answering either way (or closing the card) uses up the ask; the switch stays in
 * Profile › Notifications.
 */
export async function offersAskDue(userId: string | null | undefined): Promise<boolean> {
    if (!userId) return false;
    const asked = await AsyncStorage.getItem(ASKED_KEY(userId)).catch(() => '1');
    return !asked;
}

export async function markOffersAsked(userId: string): Promise<void> {
    await AsyncStorage.setItem(ASKED_KEY(userId), new Date().toISOString()).catch(() => {});
}
