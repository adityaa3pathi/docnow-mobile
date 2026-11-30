/**
 * Doctor list filters. The server filters, sorts and pages (`GET /consult/doctors?page=`); this file
 * maps the filter state to and from the screen's route params (so a filtered list survives going
 * back and can be deep linked) and to the API query.
 *
 * Ported from the website's client/src/lib/consult/doctorFilters.ts (P10 S2). Differences: the
 * app pages by scrolling, so the page number is not part of the state or the params, and params
 * are expo-router's plain object rather than URLSearchParams.
 */
export type DoctorSort = 'recommended' | 'soonest' | 'fee_low' | 'fee_high' | 'experience';

export interface DoctorFilterState {
    /** Part of a doctor's name. */
    q: string;
    /** Online in the doctor panel and free right now (GPs only; see /consult/now). */
    now: boolean;
    languages: string[];
    gender: 'Female' | 'Male' | null;
    minExperience: number | null;
    maxFee: number | null;
    sort: DoctorSort;
}

export const NO_FILTERS: DoctorFilterState = { q: '', now: false, languages: [], gender: null, minExperience: null, maxFee: null, sort: 'recommended' };

export const SORT_LABELS: Record<DoctorSort, string> = {
    recommended: 'Recommended',
    soonest: 'Available soonest',
    fee_low: 'Fee: low to high',
    fee_high: 'Fee: high to low',
    experience: 'Most experienced',
};
export const EXPERIENCE_STEPS = [5, 10, 15, 20];
export const FEE_STEPS = [300, 500, 800, 1000];
export const DOCTOR_PAGE_SIZE = 12;
export const SEARCH_MAX = 80;
/** Server limits on `lang`: at most 10 names of 30 characters, 200 characters joined. */
export const LANGUAGE_MAX = 10;
const LANGUAGE_PARAM_MAX = 200;

/** Can one more language be ticked without going over the server's limits? */
export function canAddLanguage(picked: string[], next: string): boolean {
    return picked.length < LANGUAGE_MAX && next.length <= 30 && [...picked, next].join(',').length <= LANGUAGE_PARAM_MAX;
}

/** The languages the server will take, in order: the rest are dropped rather than sent to fail. */
export function capLanguages(list: string[]): string[] {
    const out: string[] = [];
    for (const l of list) if (!out.includes(l) && canAddLanguage(out, l)) out.push(l);
    return out;
}

/** The route param keys this file owns; others (like `specialty`) are left alone. */
export const FILTER_PARAM_KEYS = ['q', 'now', 'lang', 'gender', 'exp', 'fee', 'sort'] as const;
type FilterParamKey = (typeof FILTER_PARAM_KEYS)[number];

/** Chosen filters, not counting search or sort. */
export function activeFilterCount(f: DoctorFilterState): number {
    return (f.now ? 1 : 0) + (f.languages.length ? 1 : 0) + (f.gender ? 1 : 0) + (f.minExperience !== null ? 1 : 0) + (f.maxFee !== null ? 1 : 0);
}

export function isFiltered(f: DoctorFilterState): boolean {
    return activeFilterCount(f) > 0 || f.q.trim() !== '' || f.sort !== 'recommended';
}

const positive = (v: string | null, max: number): number | null => {
    if (!v || !/^\d+$/.test(v)) return null;
    const n = Number(v);
    return n >= 1 && n <= max ? n : null;
};

type Params = Record<string, string | string[] | undefined>;
const one = (p: Params, k: string): string | null => {
    const v = p[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s === undefined || s === '' ? null : s;
};

/** Param keys: q, now=1, lang=Hindi,English, gender, exp, fee, sort. Unknown or bad values are dropped, never guessed. */
export function filtersFromParams(p: Params): DoctorFilterState {
    const gender = one(p, 'gender');
    const sort = one(p, 'sort') as DoctorSort | null;
    const exp = one(p, 'exp');
    return {
        q: (one(p, 'q') ?? '').slice(0, SEARCH_MAX),
        now: one(p, 'now') === '1',
        // Same limits as the server, so an edited link can't leave the list stuck on an error.
        languages: capLanguages((one(p, 'lang') ?? '').split(',').map((l) => l.trim()).filter(Boolean)),
        gender: gender === 'Female' || gender === 'Male' ? gender : null,
        minExperience: exp !== null && /^\d+$/.test(exp) && Number(exp) <= 60 ? Number(exp) : null,
        maxFee: positive(one(p, 'fee'), 100_000),
        sort: sort && Object.prototype.hasOwnProperty.call(SORT_LABELS, sort) ? sort : 'recommended',
    };
}

/**
 * Every filter key for `router.setParams`, which merges: a default is written as '' so a filter
 * that was set before is cleared rather than kept.
 */
export function filtersToParams(f: DoctorFilterState): Record<FilterParamKey, string> {
    return {
        q: f.q.trim(),
        now: f.now ? '1' : '',
        lang: capLanguages(f.languages).join(','),
        gender: f.gender ?? '',
        exp: f.minExperience !== null ? String(f.minExperience) : '',
        fee: f.maxFee !== null ? String(f.maxFee) : '',
        sort: f.sort !== 'recommended' ? f.sort : '',
    };
}

/** The API query for one page of the list. */
export function directoryQuery(f: DoctorFilterState, specialtyId: string | null, page = 1): Record<string, string | number> {
    const q: Record<string, string | number> = { page, pageSize: DOCTOR_PAGE_SIZE, sort: f.sort };
    if (specialtyId) q.specialtyId = specialtyId;
    if (f.q.trim()) q.q = f.q.trim();
    if (f.now) q.now = 1;
    const langs = capLanguages(f.languages);
    if (langs.length) q.lang = langs.join(',');
    if (f.gender) q.gender = f.gender;
    if (f.minExperience !== null) q.minExperience = f.minExperience;
    if (f.maxFee !== null) q.maxFee = f.maxFee;
    return q;
}

/** The page after `last`, or undefined once every doctor is loaded. */
export function nextDirectoryPage(last: { page: number; pageSize: number; total: number; items: unknown[] }): number | undefined {
    return last.items.length > 0 && last.page * last.pageSize < last.total ? last.page + 1 : undefined;
}

/**
 * Pages joined in order, each doctor once. The server sorts live (online doctors first, soonest
 * free time), so a doctor who moved down a page while scrolling would come back: the repeat is
 * dropped. One who moved up into a page already loaded is missed until the list is refreshed;
 * fixing that needs a cursor from the server.
 */
export function mergeDoctorPages<T extends { id: string }>(pages: { items: T[] }[]): T[] {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const p of pages) for (const d of p.items) if (!seen.has(d.id)) { seen.add(d.id); out.push(d); }
    return out;
}
