import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorSignupDue, markDoctorSignup } from '@/lib/doctor-signup';
import { cleanup, flush, render } from '@/test-utils/render';
import { DoctorSignupRedirect } from './doctor-signup-redirect';

const user = vi.hoisted(() => ({ current: { id: 'u1', mobile: '9876543210' } as { id: string; mobile: string } | null }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: user.current }) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    default: {
      getItem: vi.fn(async (k: string) => store.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => void store.set(k, v)),
      removeItem: vi.fn(async (k: string) => void store.delete(k)),
      clear: () => store.clear(),
    },
  };
});

beforeEach(() => {
  (AsyncStorage as unknown as { clear: () => void }).clear();
  vi.mocked(router.push).mockClear();
  user.current = { id: 'u1', mobile: '9876543210' };
});
afterEach(async () => cleanup());

describe('after a "Join as a doctor" sign-up', () => {
  it('opens the doctor application form once for the new account', async () => {
    await markDoctorSignup('+91 98765 43210');
    await render(<DoctorSignupRedirect />);
    await flush();
    expect(router.push).toHaveBeenCalledWith('/doctor/apply');
    expect(await doctorSignupDue('9876543210')).toBe(false);

    await cleanup();
    await render(<DoctorSignupRedirect />);
    await flush();
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a patient sign-up or a different account', async () => {
    await render(<DoctorSignupRedirect />);
    await flush();
    await markDoctorSignup('9000000000');
    await cleanup();
    await render(<DoctorSignupRedirect />);
    await flush();
    expect(router.push).not.toHaveBeenCalled();
    expect(await doctorSignupDue('9000000000')).toBe(true);
  });
});
