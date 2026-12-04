import { describe, expect, it } from 'vitest';

import { appVersion, compareVersions, isBelowMinimum, parseVersion } from '@/lib/app-version';

describe('app version', () => {
  it('reads this build’s version from the app config', () => {
    expect(appVersion()).toBe('1.2.0');
  });

  it('parses x.y.z and nothing else', () => {
    expect(parseVersion('1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion(' 10.0.1 ')).toEqual([10, 0, 1]);
    for (const bad of ['1.2', '1.2.3.4', 'v1.2.3', '1.2.x', '', null, undefined, 123]) expect(parseVersion(bad)).toBeNull();
  });

  it('compares numerically, not as text', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.2.0', '1.2.0')).toBe(0);
    expect(compareVersions('1.2.0', '1.2.1')).toBeLessThan(0);
    expect(compareVersions('2.0.0', '1.99.99')).toBeGreaterThan(0);
    expect(compareVersions('0.9.9', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('1.2', '1.2.0')).toBeNull();
  });

  it('is below the minimum only when both versions are readable and older', () => {
    expect(isBelowMinimum('1.2.0', '1.3.0')).toBe(true);
    expect(isBelowMinimum('1.2.0', '1.2.0')).toBe(false);
    expect(isBelowMinimum('1.3.0', '1.2.9')).toBe(false);
    expect(isBelowMinimum(null, '1.3.0')).toBe(false);
    expect(isBelowMinimum('1.2.0', 'latest')).toBe(false);
  });
});
