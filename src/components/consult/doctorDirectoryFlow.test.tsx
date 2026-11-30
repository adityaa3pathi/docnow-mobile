import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DoctorsScreen from '@/app/(tabs)/doctors';
import { consult, instant } from '@/lib/consult/api';
import type { DoctorPage, DoctorSummary, Specialty } from '@/lib/consult/types';
import { cleanup, flush, render } from '@/test-utils/render';

// The screen reads its filters from the route params; setParams merges into them like expo-router does.
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('expo-router', () => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    setParams: vi.fn((p: Record<string, string>) => { route.params = { ...route.params, ...p }; }),
  },
  useLocalSearchParams: () => route.params,
}));
vi.mock('expo-image', () => ({ Image: () => null }));

const GP: Specialty = { id: 's-gp', name: 'General Physician', slug: 'general-physician', isActive: true };
const DERMA: Specialty = { id: 's-derma', name: 'Dermatology', slug: 'dermatology', isActive: true };
const doc = (id: string, displayName: string, over: Partial<DoctorSummary> = {}): DoctorSummary => ({
  id, displayName, photoUrl: null, qualification: 'MBBS', experienceYears: 10, languages: ['Hindi'], bio: null,
  consultationFee: 400, slotMinutes: 15, specialty: { id: GP.id, name: GP.name, slug: GP.slug }, nextSlotAt: null, ...over,
});
const ANIL = doc('d1', 'Dr. Anil Rao', { onlineNow: true });
const MEERA = doc('d2', 'Dr. Meera Iyer', { gender: 'Female' });
const page = (items: DoctorSummary[], over: Partial<DoctorPage> = {}): DoctorPage => ({
  items, total: items.length, page: 1, pageSize: 12, languages: ['Hindi', 'English'], onlineSpecialtyId: GP.id, ...over,
});

const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const text = () => document.body.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((b) => b.textContent === label) ?? null;
const lastQuery = () => vi.mocked(consult.directory).mock.calls.at(-1)?.[0];
async function tap(el: HTMLElement | null) {
  if (!el) throw new Error('Element not found');
  await act(async () => el.click());
}
// React Query hands results over on a timer: let it run before asserting.
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await flush();
  }
}
async function typeSearch(value: string) {
  const el = $('doctor-search') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

let client: QueryClient;
const screen = () => <QueryClientProvider client={client}><DoctorsScreen /></QueryClientProvider>;
async function show() {
  const r = await render(screen());
  await settle();
  // Re-render after a param change, as the router would.
  return async () => { await r.rerender(screen()); await settle(); };
}

beforeEach(() => {
  route.params = {};
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(consult, 'specialties').mockResolvedValue([GP, DERMA]);
  vi.spyOn(consult, 'directory').mockResolvedValue(page([ANIL, MEERA]));
  // The instant card has its own tests; keep it hidden here.
  vi.spyOn(instant, 'availability').mockResolvedValue({ specialty: null, online: 0, free: 0, feeMinPaise: null, feeMaxPaise: null, nextSlot: null });
});
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  vi.mocked(router.setParams).mockClear();
  vi.mocked(router.push).mockClear();
});

describe('Consult tab doctor discovery', () => {
  it('loads the first page from the server and marks who is online now', async () => {
    await show();
    expect(lastQuery()).toEqual({ page: 1, pageSize: 12, sort: 'recommended' });
    expect(text()).toContain('Dr. Anil Rao');
    expect(text()).toContain('Dr. Meera Iyer');
    expect($('doctor-count')?.textContent).toBe('2 doctors');
    expect(document.querySelectorAll('[data-testid="online-now-badge"]')).toHaveLength(1);
    expect(byLabel('Clear all filters')).toBeNull();
  });

  it('reads filters from a deep link and sends them to the server', async () => {
    route.params = { specialty: GP.id, now: '1', lang: 'Hindi', sort: 'fee_low', fee: 'abc' };
    await show();
    expect(lastQuery()).toEqual({ page: 1, pageSize: 12, sort: 'fee_low', specialtyId: GP.id, now: 1, lang: 'Hindi' });
    expect($('doctor-filters-open')?.textContent).toBe('Filters · 2');
    expect($('doctor-count')?.textContent).toBe('2 doctors match');
  });

  it('Online now narrows the list and offers Consult a Doc now', async () => {
    const reload = await show();
    expect($('online-now-banner')).toBeNull();
    vi.mocked(consult.directory).mockResolvedValue(page([ANIL]));
    await tap($('doctor-online-now'));
    expect(router.setParams).toHaveBeenLastCalledWith(expect.objectContaining({ now: '1', q: '', sort: '' }));
    await reload();
    expect(lastQuery()).toMatchObject({ now: 1 });
    expect($('doctor-online-now')?.getAttribute('aria-pressed')).toBe('true');
    expect(text()).not.toContain('Dr. Meera Iyer');
    await tap($('online-now-banner')?.querySelector('[aria-label="Consult a Doc now"]') ?? null);
    expect(router.push).toHaveBeenCalledWith('/consult/now');
  });

  it('searches by name after a short pause, not on every letter', async () => {
    await show();
    await typeSearch('An');
    await typeSearch('Anil ');
    expect(router.setParams).not.toHaveBeenCalled();
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    expect(router.setParams).toHaveBeenCalledTimes(1);
    expect(router.setParams).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Anil' }));
  });

  it('the filter sheet changes nothing until Show doctors', async () => {
    const reload = await show();
    await tap($('doctor-filters-open'));
    const sheet = $('doctor-filter-sheet')!;
    expect(sheet.textContent).toContain('English');
    await tap(sheet.querySelector('[aria-label="Female doctor"]'));
    await tap(sheet.querySelector(`[aria-label="Up to ${'₹'}500"]`));
    expect(sheet.querySelector('[aria-label="Female doctor"]')?.getAttribute('aria-checked')).toBe('true');
    expect(router.setParams).not.toHaveBeenCalled();
    await tap($('doctor-filters-apply'));
    expect(router.setParams).toHaveBeenLastCalledWith(expect.objectContaining({ gender: 'Female', fee: '500', now: '' }));
    await reload();
    expect(lastQuery()).toMatchObject({ gender: 'Female', maxFee: 500 });
    expect($('doctor-filters-open')?.textContent).toBe('Filters · 2');
  });

  it('says why a filtered list is empty, and clears filters from there', async () => {
    route.params = { q: 'Zed' };
    vi.mocked(consult.directory).mockResolvedValue(page([]));
    await show();
    expect(text()).toContain('No doctor\'s name matches "Zed"');
    await tap(button('Clear filters'));
    expect(router.setParams).toHaveBeenLastCalledWith({ q: '', now: '', lang: '', gender: '', exp: '', fee: '', sort: '' });
  });

  it('Online now in another specialty explains it is for General Physicians', async () => {
    route.params = { specialty: DERMA.id, now: '1' };
    vi.mocked(consult.directory).mockResolvedValue(page([]));
    await show();
    expect(text()).toContain('Online now is for General Physicians');
  });

  it('a link with an unknown specialty shows every doctor instead of an error', async () => {
    route.params = { specialty: 'dermatology' };
    await show();
    expect(lastQuery()).toEqual({ page: 1, pageSize: 12, sort: 'recommended' });
    expect(text()).toContain('Dr. Anil Rao');
  });

  it('with no online specialty on the server, an empty Online now list just says no Doc is online', async () => {
    route.params = { specialty: GP.id, now: '1' };
    vi.mocked(consult.directory).mockResolvedValue(page([], { onlineSpecialtyId: null }));
    await show();
    expect(text()).not.toContain('Online now is for General Physicians');
    expect(text()).toContain('No Doc is online right now');
  });

  it('no Doc online offers the full list again', async () => {
    route.params = { now: '1' };
    vi.mocked(consult.directory).mockResolvedValue(page([]));
    await show();
    expect(text()).toContain('No Doc is online right now');
    await tap(button('Show all doctors'));
    expect(router.setParams).toHaveBeenLastCalledWith(expect.objectContaining({ now: '' }));
  });
});
