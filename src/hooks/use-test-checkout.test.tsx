/**
 * Lab tests checkout: every initiate carries an idempotency key, a retry (a second tap, after a
 * dismissed payment, a crash or a killed app) sends the same key so the server returns the same
 * booking, and the key is forgotten only once the booking has settled.
 */
import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/api';
import { openCheckout } from '@/lib/razorpay';
import { cleanup, renderHook } from '@/test-utils/render';
import { useTestCheckout } from './use-test-checkout';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => storage.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => void storage.set(k, v)),
    removeItem: vi.fn(async (k: string) => void storage.delete(k)),
    getAllKeys: vi.fn(async () => [...storage.keys()]),
  },
}));
const ids = vi.hoisted(() => ({ n: 0 }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++ids.n}` }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', name: 'Asha', mobile: '9876543210', email: null } }) }));
vi.mock('@/lib/razorpay', () => ({ openCheckout: vi.fn() }));

const slot = { stm_id: 'slot-7', display_time: '8-9 AM', slot_time: '08:00' } as never;
const address = { id: 'addr-1', pincode: '110001' } as never;
const items = [{ testCode: 'CBC', patientId: 'p1' }];
const args = { slot, slotDate: '2026-12-05', address, promo: null, cartId: 'cart-1', items };
const paid = { kind: 'paid', payment: { razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_1', razorpay_signature: 'sig' } };

let post: { mock: { calls: unknown[][] }; mockImplementation: (fn: (url: string) => Promise<unknown>) => unknown };

beforeEach(() => {
  storage.clear();
  ids.n = 0;
  vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  vi.spyOn(api, 'delete').mockResolvedValue({ data: {} });
  post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
    if (url === '/api/payments/validate') return { data: { valid: true, unavailable: [] } };
    if (url === '/api/payments/initiate') return { data: { bookingId: 'bk-1', razorpayOrderId: 'order_1', keyId: 'rzp_key', amount: 49900 } };
    if (url === '/api/payments/verify') return { data: { success: true, bookingId: 'bk-1', status: 'CONFIRMED' } };
    return { data: {} };
  });
});
afterEach(cleanup);

const Wrapper = ({ children }: { children: ReactNode }) => <>{children}</>;
const keysSent = () =>
  (post.mock.calls as unknown[][]).filter((c) => c[0] === '/api/payments/initiate').map((c) => (c[2] as { headers: Record<string, string> }).headers['x-idempotency-key']);

describe('useTestCheckout idempotency', () => {
  it('sends the same key again after a dismissed payment, so a retry reuses the booking', async () => {
    vi.mocked(openCheckout).mockResolvedValueOnce({ kind: 'dismissed' } as never).mockResolvedValueOnce(paid as never);
    const { result } = await renderHook(() => useTestCheckout(), Wrapper);

    expect((await result.current.startCheckout(args)).success).toBe(false);
    expect((await result.current.startCheckout(args)).success).toBe(true);

    const [first, second] = keysSent();
    expect(first).toMatch(/^k_/);
    expect(second).toBe(first);
  });

  it('keeps the key when verification fails, so paying again cannot make a second booking', async () => {
    vi.mocked(openCheckout).mockResolvedValue(paid as never);
    post.mockImplementation(async (url: string) => {
      if (url === '/api/payments/verify') throw new Error('timeout');
      if (url === '/api/payments/validate') return { data: { valid: true, unavailable: [] } };
      return { data: { bookingId: 'bk-1', razorpayOrderId: 'order_1', keyId: 'rzp_key', amount: 49900 } };
    });
    const { result } = await renderHook(() => useTestCheckout(), Wrapper);
    expect((await result.current.startCheckout(args)).success).toBe(false);
    await result.current.startCheckout(args);
    const [first, second] = keysSent();
    expect(second).toBe(first);
  });

  it('sends a new key when the order changed after a dismissed payment (a test added, a promo applied)', async () => {
    vi.mocked(openCheckout).mockResolvedValue({ kind: 'dismissed' } as never);
    const { result } = await renderHook(() => useTestCheckout(), Wrapper);
    await result.current.startCheckout(args);
    await result.current.startCheckout({ ...args, items: [...items, { testCode: 'LFT', patientId: 'p1' }] });
    await result.current.startCheckout({ ...args, promo: { code: 'DOC20' } as never });
    await result.current.startCheckout(args);
    const [first, added, promo, again] = keysSent();
    expect(new Set([first, added, promo]).size).toBe(3);
    expect(again).toBe(first);
  });

  it('forgets the key once the booking is confirmed, so the next booking gets a new one', async () => {
    vi.mocked(openCheckout).mockResolvedValue(paid as never);
    const { result } = await renderHook(() => useTestCheckout(), Wrapper);
    expect((await result.current.startCheckout(args)).success).toBe(true);
    expect(storage.size).toBe(0);
    await result.current.startCheckout(args);
    const [first, second] = keysSent();
    expect(second).not.toBe(first);
  });

  it('forgets the key after a free booking (100% promo) too', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/api/payments/validate') return { data: { valid: true, unavailable: [] } };
      return { data: { bookingId: 'bk-2', status: 'confirmed', amount: 0 } };
    });
    const { result } = await renderHook(() => useTestCheckout(), Wrapper);
    expect((await result.current.startCheckout(args)).success).toBe(true);
    expect(openCheckout).not.toHaveBeenCalled();
    expect(storage.size).toBe(0);
  });

  describe('when the server says the key is spent (409)', () => {
    const refused = (code: string, error = 'That checkout attempt has ended. Please try again.') =>
      Object.assign(new Error('Request failed with status code 409'), { isAxiosError: true, response: { status: 409, data: { code, error } } });

    function initiateAnswers(...answers: (Error | null)[]) {
      post.mockImplementation(async (url: string) => {
        if (url === '/api/payments/validate') return { data: { valid: true, unavailable: [] } };
        if (url === '/api/payments/verify') return { data: { success: true, bookingId: 'bk-9', status: 'CONFIRMED' } };
        const answer = answers.shift();
        if (answer) throw answer;
        return { data: { bookingId: 'bk-9', razorpayOrderId: 'order_9', keyId: 'rzp_key', amount: 49900 } };
      });
    }

    it.each(['IDEMPOTENCY_KEY_ENDED', 'IDEMPOTENCY_KEY_REUSED'])('%s: retries once with a fresh key and books', async (code) => {
      // An earlier attempt with this order left a key behind whose booking then failed.
      vi.mocked(openCheckout).mockResolvedValue(paid as never);
      initiateAnswers(refused(code));
      const { result } = await renderHook(() => useTestCheckout(), Wrapper);
      expect(await result.current.startCheckout(args)).toEqual({ success: true, bookingId: 'bk-9' });
      const [spent, fresh] = keysSent();
      expect(fresh).toMatch(/^k_/);
      expect(fresh).not.toBe(spent);
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it('does not loop: a second refusal is shown', async () => {
      initiateAnswers(refused('IDEMPOTENCY_KEY_ENDED'), refused('IDEMPOTENCY_KEY_ENDED'));
      const { result } = await renderHook(() => useTestCheckout(), Wrapper);
      expect((await result.current.startCheckout(args)).success).toBe(false);
      expect(keysSent()).toHaveLength(2);
      expect(Alert.alert).toHaveBeenCalledWith('Checkout Error', 'That checkout attempt has ended. Please try again.');
    });

    it('keeps the key while the first request is still running, and shows the server\'s message', async () => {
      initiateAnswers(refused('IDEMPOTENCY_IN_PROGRESS', 'Your booking is still being set up. Please try again in a moment.'));
      vi.mocked(openCheckout).mockResolvedValue({ kind: 'dismissed' } as never);
      const { result } = await renderHook(() => useTestCheckout(), Wrapper);
      expect((await result.current.startCheckout(args)).success).toBe(false);
      expect(keysSent()).toHaveLength(1);
      expect(Alert.alert).toHaveBeenCalledWith('Checkout Error', 'Your booking is still being set up. Please try again in a moment.');
      // Trying again moments later uses the same key, so it gets that booking rather than a second one.
      await result.current.startCheckout(args);
      const [first, again] = keysSent();
      expect(again).toBe(first);
    });
  });
});
