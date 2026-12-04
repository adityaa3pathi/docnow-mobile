import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act, type ReactNode } from 'react';
import { Linking } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import OffersScreen from '@/app/account/offers';
import { api } from '@/lib/api';
import type { AvailablePromo } from '@/lib/checkout/types';
import { getPermissionState, registerPushToken, requestPermission } from '@/lib/notifications';
import { cleanup, flush, render } from '@/test-utils/render';
import { CampaignSettings } from './campaign-settings';
import { OffersAsk } from './offers-ask';

vi.mock('expo-router', () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const auth = vi.hoisted(() => ({ user: { id: 'u1', role: 'USER' } as { id: string; role: string } | null }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: auth.user }) }));
const asked = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => asked.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => void asked.set(k, v)),
    removeItem: vi.fn(),
    getAllKeys: vi.fn(async () => []),
  },
}));
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
  errorMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock('@/lib/notifications', () => ({
  appVersion: () => '1.1.0',
  getPermissionState: vi.fn(async () => 'granted'),
  requestPermission: vi.fn(async () => 'granted'),
  registerPushToken: vi.fn(async () => 'registered'),
}));

const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
async function tap(el: HTMLElement | null, what = '') {
  if (!el) throw new Error(`Element not found ${what}`);
  await act(async () => el.click());
}
const tapLabel = (label: string) => tap(byLabel(label), label);
// React Native Web draws a Switch around a checkbox input.
const flip = (id: string) => tap($(id)?.querySelector('input') ?? null, id);
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    await flush();
  }
}
function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

let consent = { offers: false, updates: true, offersSince: null as string | null };
const promos: AvailablePromo[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  asked.clear();
  auth.user = { id: 'u1', role: 'USER' };
  consent = { offers: false, updates: true, offersSince: null };
  promos.length = 0;
  vi.mocked(getPermissionState).mockResolvedValue('granted');
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/api/notifications/preferences') return { data: consent };
    if (url === '/api/promos/available') return { data: promos };
    throw new Error(`unexpected GET ${url}`);
  });
  vi.mocked(api.put).mockImplementation(async (_url: string, body: unknown) => {
    const { offers, updates } = body as { offers?: boolean; updates?: boolean };
    consent = { offers: offers ?? consent.offers, updates: updates ?? consent.updates, offersSince: (offers ?? consent.offers) ? '2026-12-03T10:00:00.000Z' : null };
    return { data: consent };
  });
});
afterEach(async () => cleanup());

describe('Profile › Notifications: offers and updates (P14)', () => {
  it('starts with offers off and updates on, and saves each switch with where it was changed', async () => {
    await render(withQuery(<CampaignSettings />));
    await settle();
    expect($('offers-switch')?.querySelector('input')?.checked).toBe(false);
    expect($('updates-switch')?.querySelector('input')?.checked).toBe(true);

    await flip('offers-switch');
    await settle();
    expect(api.put).toHaveBeenLastCalledWith('/api/notifications/preferences', { offers: true, source: 'profile', appVersion: '1.1.0' });
    expect($('offers-switch')?.querySelector('input')?.checked).toBe(true);

    await flip('updates-switch');
    await settle();
    expect(api.put).toHaveBeenLastCalledWith('/api/notifications/preferences', { updates: false, source: 'profile', appVersion: '1.1.0' });
    expect($('updates-switch')?.querySelector('input')?.checked).toBe(false);
    expect(text()).toContain("don't depend on these switches");
  });

  it('keeps the old value and says so when saving fails', async () => {
    vi.mocked(api.put).mockRejectedValueOnce(new Error('500'));
    await render(withQuery(<CampaignSettings />));
    await settle();
    await flip('offers-switch');
    await settle();
    expect(text()).toContain('We could not save that');
    expect($('offers-switch')?.querySelector('input')?.checked).toBe(false);
  });

  it("points to the phone's settings when DocNow's notifications are off there", async () => {
    vi.mocked(getPermissionState).mockResolvedValue('denied');
    // React Native Web's Linking has no openSettings; the phone's does.
    const open = vi.fn(async () => {});
    (Linking as { openSettings?: () => Promise<void> }).openSettings = open;
    await render(withQuery(<CampaignSettings />));
    await settle();
    await tapLabel("Notifications are off for DocNow in your phone's settings. Open settings");
    expect(open).toHaveBeenCalled();
  });

  it('shows doctors and staff the updates switch only', async () => {
    auth.user = { id: 'd1', role: 'DOCTOR' };
    await render(withQuery(<CampaignSettings />));
    await settle();
    expect($('offers-switch')).toBeNull();
    expect($('updates-switch')).not.toBeNull();
  });

  it('offers a retry when the switches fail to load', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    await render(withQuery(<CampaignSettings />));
    await settle();
    expect($('offers-switch')).toBeNull();
    await tapLabel('Try loading offer settings again');
    await settle();
    expect($('offers-switch')).not.toBeNull();
  });
});

describe('Offers question after an order (P14)', () => {
  it('asks once; yes opts in from "after-order" and asks the phone for permission if it never did', async () => {
    vi.mocked(getPermissionState).mockResolvedValue('undetermined');
    await render(withQuery(<OffersAsk />));
    await settle();
    expect(text()).toContain('Want to hear about offers?');

    await tapLabel('Yes, send me offers');
    await settle();
    expect(api.put).toHaveBeenCalledWith('/api/notifications/preferences', { offers: true, source: 'after-order', appVersion: '1.1.0' });
    expect(requestPermission).toHaveBeenCalled();
    expect(registerPushToken).toHaveBeenCalledWith('u1');
    expect(text()).toContain('turn this off any time in Profile › Notifications');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('docnow_offers_asked_u1', expect.any(String));

    await cleanup();
    await render(withQuery(<OffersAsk />));
    await settle();
    expect($('offers-ask')).toBeNull();
  });

  it("says where to turn notifications on when the phone blocks them, and still counts the yes", async () => {
    vi.mocked(getPermissionState).mockResolvedValue('denied');
    const open = vi.fn(async () => {});
    (Linking as { openSettings?: () => Promise<void> }).openSettings = open;
    await render(withQuery(<OffersAsk />));
    await settle();
    await tapLabel('Yes, send me offers');
    await settle();
    expect(api.put).toHaveBeenCalled();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(text()).toContain("turn them on there to get offers");
    await tapLabel('Open settings to turn on notifications');
    expect(open).toHaveBeenCalled();
  });

  it('keeps "Done" when the permission step fails after the save', async () => {
    vi.mocked(getPermissionState).mockResolvedValue('undetermined');
    vi.mocked(requestPermission).mockRejectedValueOnce(new Error('native'));
    await render(withQuery(<OffersAsk />));
    await settle();
    await tapLabel('Yes, send me offers');
    await settle();
    expect(text()).toContain("Done. We'll send the occasional offer.");
    expect(text()).not.toContain('We could not save that');
  });

  it('"No thanks" saves nothing, hides the card and uses up the ask', async () => {
    await render(withQuery(<OffersAsk />));
    await settle();
    await tapLabel('No thanks');
    await settle();
    expect(api.put).not.toHaveBeenCalled();
    expect($('offers-ask')).toBeNull();
    expect(asked.has('docnow_offers_asked_u1')).toBe(true);
  });

  it('keeps the question and says so when saving yes fails', async () => {
    vi.mocked(api.put).mockRejectedValueOnce(new Error('500'));
    await render(withQuery(<OffersAsk />));
    await settle();
    await tapLabel('Yes, send me offers');
    await settle();
    expect(text()).toContain('We could not save that');
    expect(asked.size).toBe(0);
  });

  it('is not shown to someone already opted in, to doctors or staff, or on a phone without push', async () => {
    consent.offers = true;
    await render(withQuery(<OffersAsk />));
    await settle();
    expect($('offers-ask')).toBeNull();
    expect(asked.has('docnow_offers_asked_u1')).toBe(true);
    await cleanup();

    consent.offers = false;
    for (const role of ['DOCTOR', 'MANAGER', 'SUPER_ADMIN']) {
      auth.user = { id: `staff-${role}`, role };
      await render(withQuery(<OffersAsk />));
      await settle();
      expect($('offers-ask')).toBeNull();
      await cleanup();
    }

    auth.user = { id: 'u2', role: 'USER' };
    vi.mocked(getPermissionState).mockResolvedValue('unsupported');
    await render(withQuery(<OffersAsk />));
    await settle();
    expect($('offers-ask')).toBeNull();
  });
});

describe('Offers page (docnow://offers)', () => {
  const promo = (over: Partial<AvailablePromo>): AvailablePromo => ({
    id: 'p1', code: 'HEALTH20', description: 'On all full-body packages', discountType: 'PERCENTAGE', discountValue: 20,
    maxDiscount: 300, minOrderValue: 999, expiresAt: null, ...over,
  });

  it('lists the codes on sale with their terms, leaves out ended ones, and links to lab tests', async () => {
    promos.push(
      promo({}),
      promo({ id: 'p2', code: 'FLAT100', description: null, discountType: 'FLAT', discountValue: 100, maxDiscount: null, minOrderValue: 0, expiresAt: '2099-01-15T18:29:59.000Z' }),
      promo({ id: 'p3', code: 'OLD', expiresAt: '2020-01-01T00:00:00.000Z' }),
      promo({ id: 'p4', code: 'ODD', expiresAt: 'soon' }),
    );
    await render(withQuery(<OffersScreen />));
    await settle();
    expect($('offer-HEALTH20')?.textContent).toContain('20% off, up to ₹300');
    expect($('offer-HEALTH20')?.textContent).toContain('On orders of ₹999 or more');
    expect($('offer-FLAT100')?.textContent).toContain('₹100 off');
    expect($('offer-FLAT100')?.textContent).toContain('Valid till 15 Jan 2099');
    expect($('offer-FLAT100')?.textContent).toContain('2099');
    expect($('offer-OLD')).toBeNull();
    // An unreadable end date is shown without one, not hidden.
    expect($('offer-ODD')?.textContent).not.toContain('Valid till');
    await tapLabel('Browse lab tests');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/tests/explore', params: { segment: 'tests' } });
  });

  it('says so when there are no offers', async () => {
    await render(withQuery(<OffersScreen />));
    await settle();
    expect(text()).toContain('No offers right now');
  });
});
