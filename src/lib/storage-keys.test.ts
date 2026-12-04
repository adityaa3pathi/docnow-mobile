/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import { DEVICE_KEYS, isUserKey, USER_KEY_PREFIXES, USER_KEYS, USER_SECURE_KEYS } from './storage-keys';

// Every app source file's text, read by Vite at test time (tests and test helpers left out).
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/test-utils/**', '!/src/lib/storage-keys.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const files = Object.entries(sources).map(([path, text]) => ({ path: path.replace(/^\/src\//, ''), text }));

const usesStorage = (text: string) => /from '(@react-native-async-storage\/async-storage|expo-secure-store)'/.test(text);

describe('every stored key is listed in lib/storage-keys', () => {
  it('finds the files that store things (the scan works)', () => {
    expect(files.filter((f) => usesStorage(f.text)).map((f) => f.path)).toEqual(
      expect.arrayContaining(['lib/support/store.ts', 'lib/api.ts', 'components/doctor/prescription-pad.tsx']),
    );
  });

  it('no storage call names its key inline', () => {
    const inline = /\b(AsyncStorage|SecureStore|store\??)\.(getItem|setItem|removeItem|mergeItem|getItemAsync|setItemAsync|deleteItemAsync)\(\s*['"`]/;
    expect(files.filter((f) => inline.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it('no file that stores things defines a key or prefix of its own', () => {
    // e.g. `const DRAFT_KEY = 'x'` or `const keyFor = (id) => \`x_${id}\`` next to an AsyncStorage call.
    const ownKey = /\bconst\s+\w*(key|prefix)\w*\s*(:[^=]+)?=\s*(\([^)]*\)\s*=>\s*)?['"`][^$'"`]/i;
    expect(files.filter((f) => usesStorage(f.text) && ownKey.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it('no key is spelled out again outside the list', () => {
    const listed = [...Object.values(USER_KEYS), ...Object.values(USER_KEY_PREFIXES), ...Object.values(USER_SECURE_KEYS), ...Object.values(DEVICE_KEYS)];
    const spelled = (text: string) => /['"`]docnow_[a-z_]+['"`$]/.test(text) || listed.some((key) => text.includes(`'${key}`) || text.includes(`\`${key}`));
    expect(files.filter((f) => spelled(f.text)).map((f) => f.path)).toEqual([]);
  });
});

describe('isUserKey', () => {
  it('covers every user key and prefix, and no device key', () => {
    for (const key of Object.values(USER_KEYS)) expect(isUserKey(key)).toBe(true);
    for (const prefix of Object.values(USER_KEY_PREFIXES)) expect(isUserKey(`${prefix}abc-123`)).toBe(true);
    for (const key of Object.values(DEVICE_KEYS)) expect(isUserKey(key)).toBe(false);
    expect(isUserKey('some_library_key')).toBe(false);
  });

  it('no two entries share a name, and no prefix swallows a device key', () => {
    const all = [...Object.values(USER_KEYS), ...Object.values(USER_KEY_PREFIXES), ...Object.values(USER_SECURE_KEYS), ...Object.values(DEVICE_KEYS)];
    expect(new Set(all).size).toBe(all.length);
  });
});
