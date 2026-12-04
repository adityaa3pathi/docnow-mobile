/**
 * This build's version and the rules for comparing versions. Kept apart from the API client and
 * notifications so both can use it without importing each other.
 *
 * Versions are plain x.y.z (app.json `version`). With expo-updates on the `appVersion` runtime
 * policy, an over-the-air update only reaches builds of the same version, so this is also the
 * native build's version.
 */
import Constants from 'expo-constants';

const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

/** This build's version, or null when it is missing or not x.y.z. */
export function appVersion(): string | null {
    const v = Constants.expoConfig?.version;
    return typeof v === 'string' && VERSION.test(v) ? v : null;
}

/** [major, minor, patch], or null when the text is not x.y.z. */
export function parseVersion(v: unknown): [number, number, number] | null {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (!VERSION.test(s)) return null;
    const [a, b, c] = s.split('.').map(Number);
    return [a, b, c];
}

/** Negative when a < b, 0 when equal, positive when a > b. Null when either is not x.y.z. */
export function compareVersions(a: unknown, b: unknown): number | null {
    const x = parseVersion(a);
    const y = parseVersion(b);
    if (!x || !y) return null;
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
}

/**
 * True only when both versions are readable and `running` is older than `minimum`. Anything
 * unreadable lets the person in: a bad value must never lock everyone out.
 */
export function isBelowMinimum(running: unknown, minimum: unknown): boolean {
    const c = compareVersions(running, minimum);
    return c !== null && c < 0;
}
