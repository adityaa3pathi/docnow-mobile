import { describe, expect, it } from 'vitest';

import { addressIconKind } from './address-icon';
import { distanceLabel, distanceMetres, formatDistance, pointOf } from './distance';
import { highlight } from './highlight';
import { addRecent, parseRecent, RECENT_LIMIT } from './recent-searches';

const bold = (text: string, query: string) =>
  highlight(text, query)
    .map((r) => (r.match ? `[${r.text}]` : r.text))
    .join('');

describe('highlight', () => {
  it('bolds the typed text wherever it appears, ignoring case', () => {
    expect(bold('Sector 46, Gurugram', 'sector')).toBe('[Sector] 46, Gurugram');
    expect(bold('Malviya Nagar', 'NAGAR')).toBe('Malviya [Nagar]');
  });

  it('bolds a phrase across its space and each typed word on its own', () => {
    expect(bold('Sector 46, Gurugram', 'sector 4')).toBe('[Sector 4]6, Gurugram');
    expect(bold('Green Valley, Sector 45', 'valley green')).toBe('[Green] [Valley], Sector 45');
  });

  it('marks every repeat and merges touching runs', () => {
    expect(bold('Nagar Nagar', 'nagar')).toBe('[Nagar] [Nagar]');
    expect(highlight('abab', 'ab')).toEqual([{ text: 'abab', match: true }]);
  });

  it('returns the text plain when nothing matches, and nothing for empty text', () => {
    expect(highlight('Jaipur', 'xyz')).toEqual([{ text: 'Jaipur', match: false }]);
    expect(highlight('Jaipur', '   ')).toEqual([{ text: 'Jaipur', match: false }]);
    expect(highlight('', 'jai')).toEqual([]);
  });

  it('treats regex characters in the query as plain text', () => {
    expect(bold('EWS/2/9 (Block A)', '(block')).toBe('EWS/2/9 [(Block] A)');
  });
});

describe('distance', () => {
  const jaipur = { latitude: 26.9124, longitude: 75.7873 };
  const delhi = { latitude: 28.6139, longitude: 77.209 };

  it('measures great-circle distance', () => {
    expect(distanceMetres(jaipur, jaipur)).toBe(0);
    // Jaipur to New Delhi is about 236 km in a straight line.
    expect(distanceMetres(jaipur, delhi) / 1000).toBeGreaterThan(230);
    expect(distanceMetres(jaipur, delhi) / 1000).toBeLessThan(242);
  });

  it('writes metres under a kilometre and kilometres after', () => {
    expect(formatDistance(0)).toBe('10 m');
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(994)).toBe('990 m');
    expect(formatDistance(996)).toBe('1.0 km');
    expect(formatDistance(1234)).toBe('1.2 km');
    expect(formatDistance(9940)).toBe('9.9 km');
    expect(formatDistance(9960)).toBe('10 km');
    expect(formatDistance(236_400)).toBe('236 km');
    expect(formatDistance(1_234_000)).toBe('1,234 km');
    expect(formatDistance(Number.NaN)).toBe('');
    expect(formatDistance(-1)).toBe('');
  });

  it('reads an address point only when it has real coordinates', () => {
    expect(pointOf({ lat: '26.9', long: '75.7' })).toEqual({ latitude: 26.9, longitude: 75.7 });
    expect(pointOf({ lat: '', long: '75.7' })).toBeNull();
    expect(pointOf({ lat: null, long: null })).toBeNull();
    expect(pointOf({ lat: '0', long: '0' })).toBeNull();
    expect(pointOf({ lat: 'abc', long: '75' })).toBeNull();
  });

  it('labels a card only when both ends are known', () => {
    expect(distanceLabel(jaipur, { lat: '26.9124', long: '75.7973' })).toBe('990 m');
    expect(distanceLabel(null, { lat: '26.9', long: '75.7' })).toBe('');
    expect(distanceLabel(jaipur, { lat: null, long: null })).toBe('');
  });
});

describe('recent searches', () => {
  const place = (n: number) => ({ placeId: `p${n}`, title: `Place ${n}`, subtitle: `Area ${n}` });

  it('puts the newest first and keeps the last five', () => {
    let list = [] as ReturnType<typeof addRecent>;
    for (let n = 1; n <= 7; n++) list = addRecent(list, place(n));
    expect(list.map((r) => r.placeId)).toEqual(['p7', 'p6', 'p5', 'p4', 'p3']);
    expect(list).toHaveLength(RECENT_LIMIT);
  });

  it('moves a repeat to the top instead of listing it twice', () => {
    const list = addRecent([place(1), place(2), place(3)], place(2));
    expect(list.map((r) => r.placeId)).toEqual(['p2', 'p1', 'p3']);
  });

  it('treats the same name under a new place id as a repeat', () => {
    const list = addRecent([place(1), place(2)], { placeId: 'new', title: 'place 2', subtitle: 'AREA 2 ' });
    expect(list.map((r) => r.placeId)).toEqual(['new', 'p1']);
  });

  it('keeps only the three fields it needs', () => {
    const [first] = addRecent([], { ...place(1), extra: 'x' } as ReturnType<typeof place>);
    expect(first).toEqual(place(1));
  });

  it('reads back what it wrote and drops anything malformed', () => {
    const list = addRecent([place(1)], place(2));
    expect(parseRecent(JSON.stringify(list))).toEqual(list);
    expect(parseRecent(null)).toEqual([]);
    expect(parseRecent('not json')).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent(JSON.stringify([null, 3, { placeId: 'x' }, { placeId: 'y', title: 'Y' }]))).toEqual([{ placeId: 'y', title: 'Y', subtitle: '' }]);
    expect(parseRecent(JSON.stringify(Array.from({ length: 9 }, (_, i) => place(i))))).toHaveLength(RECENT_LIMIT);
  });
});

describe('address icon', () => {
  it('is a plain pin until addresses carry a label', () => {
    expect(addressIconKind({})).toBe('pin');
    expect(addressIconKind({ label: null })).toBe('pin');
    expect(addressIconKind({ label: 'Gym' })).toBe('pin');
  });

  it('maps Home, Work and Other once the label exists', () => {
    expect(addressIconKind({ label: 'Home' })).toBe('home');
    expect(addressIconKind({ label: ' work ' })).toBe('work');
    expect(addressIconKind({ label: 'other' })).toBe('other');
  });
});
