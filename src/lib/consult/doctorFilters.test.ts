import { describe, expect, it } from 'vitest';
import {
    activeFilterCount, canAddLanguage, directoryQuery, filtersFromParams, filtersToParams, isFiltered, mergeDoctorPages, nextDirectoryPage, NO_FILTERS,
    type DoctorFilterState,
} from './doctorFilters';

describe('doctor filters in the route params', () => {
    it('reads every filter back from the params it wrote, and ignores other keys like the specialty', () => {
        const f: DoctorFilterState = { q: 'Anil', now: true, languages: ['Hindi', 'English'], gender: 'Female', minExperience: 10, maxFee: 500, sort: 'fee_low' };
        const p = filtersToParams(f);
        expect(p).toEqual({ q: 'Anil', now: '1', lang: 'Hindi,English', gender: 'Female', exp: '10', fee: '500', sort: 'fee_low' });
        expect(filtersFromParams({ specialty: 's-gp', ...p })).toEqual(f);
    });

    it('writes defaults as empty strings, so setParams clears a filter that was set', () => {
        expect(filtersToParams(NO_FILTERS)).toEqual({ q: '', now: '', lang: '', gender: '', exp: '', fee: '', sort: '' });
        expect(filtersToParams({ ...NO_FILTERS, q: '   ' }).q).toBe('');
        expect(filtersFromParams(filtersToParams(NO_FILTERS))).toEqual(NO_FILTERS);
    });

    it('drops bad or unknown values instead of guessing', () => {
        expect(filtersFromParams({ now: 'yes', gender: 'Other', exp: '-3', fee: '0', sort: 'cheap', lang: ',,' })).toEqual(NO_FILTERS);
        expect(filtersFromParams({ exp: '61', fee: '1.5', sort: 'toString' })).toEqual(NO_FILTERS);
        expect(filtersFromParams({ q: 'a'.repeat(200) }).q).toHaveLength(80);
        expect(filtersFromParams({ lang: 'Hindi,Hindi, Tamil ' }).languages).toEqual(['Hindi', 'Tamil']);
        expect(filtersFromParams({ exp: '0' }).minExperience).toBe(0);
        // Server limits: a language over 30 characters is dropped, not sent to fail.
        expect(filtersFromParams({ lang: `Hindi,${'x'.repeat(31)}` }).languages).toEqual(['Hindi']);
        // expo-router hands a repeated key over as an array: the first one counts.
        expect(filtersFromParams({ gender: ['Male', 'Female'] }).gender).toBe('Male');
    });

    it('counts chosen filters (not search or sort), and knows when anything is narrowed', () => {
        expect(activeFilterCount({ ...NO_FILTERS, now: true, languages: ['Hindi'], maxFee: 500, sort: 'fee_low', q: 'x' })).toBe(3);
        expect(isFiltered(NO_FILTERS)).toBe(false);
        expect(isFiltered({ ...NO_FILTERS, q: 'a' })).toBe(true);
        expect(isFiltered({ ...NO_FILTERS, sort: 'experience' })).toBe(true);
    });

    it('never sends more languages than the server takes', () => {
        const many = Array.from({ length: 12 }, (_, i) => `Lang${i}`);
        expect(canAddLanguage(many.slice(0, 9), 'Tamil')).toBe(true);
        expect(canAddLanguage(many.slice(0, 10), 'Tamil')).toBe(false);
        // Six 30-letter names joined are 185 characters: one more fits only up to 200.
        const long = ['x', 'y', 'z', 'w', 'v', 'u'].map((c) => c.repeat(30));
        expect(canAddLanguage(long, 'a'.repeat(14))).toBe(true);
        expect(canAddLanguage(long, 'a'.repeat(15))).toBe(false);
        expect(String(directoryQuery({ ...NO_FILTERS, languages: many }, null).lang).split(',')).toHaveLength(10);
        expect(filtersToParams({ ...NO_FILTERS, languages: many }).lang.split(',')).toHaveLength(10);
    });

    it('builds the API query with paging, and only the filters that are set', () => {
        expect(directoryQuery(NO_FILTERS, null)).toEqual({ page: 1, pageSize: 12, sort: 'recommended' });
        expect(directoryQuery({ ...NO_FILTERS, q: ' Dr Anil ', now: true, languages: ['Hindi', 'Tamil'], minExperience: 0 }, 'spec-1', 2)).toEqual({
            page: 2, pageSize: 12, sort: 'recommended', specialtyId: 'spec-1', q: 'Dr Anil', now: 1, lang: 'Hindi,Tamil', minExperience: 0,
        });
    });
});

describe('doctor list paging', () => {
    const page = (n: number, ids: string[], total: number) => ({ page: n, pageSize: 2, total, items: ids.map((id) => ({ id })) });

    it('asks for the next page until every doctor is loaded', () => {
        expect(nextDirectoryPage(page(1, ['a', 'b'], 5))).toBe(2);
        expect(nextDirectoryPage(page(3, ['e'], 5))).toBeUndefined();
        expect(nextDirectoryPage(page(2, ['c', 'd'], 4))).toBeUndefined();
        // The list shrank under us: an empty page ends it instead of asking forever.
        expect(nextDirectoryPage(page(2, [], 9))).toBeUndefined();
    });

    it('joins pages in order and shows a doctor who moved pages only once', () => {
        expect(mergeDoctorPages([page(1, ['a', 'b'], 4), page(2, ['b', 'c'], 4)]).map((d) => d.id)).toEqual(['a', 'b', 'c']);
    });
});
