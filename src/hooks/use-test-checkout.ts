import { useState } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@/lib/auth';
import { sendWithCheckoutKey } from '@/lib/checkout/attempt';
import { forgetCheckoutKeys, keyForCheckout } from '@/lib/checkout/store';
import { openCheckout } from '@/lib/razorpay';
import { reportError } from '@/lib/report';
import { cartApi, paymentsApi } from '@/lib/tests/api';
import type { Address, CartItem, PromoValidationResult, Slot } from '@/lib/tests/types';

export function useTestCheckout() {
  const { user } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const startCheckout = async ({
    slot,
    slotDate,
    address,
    promo,
    cartId,
    items,
  }: {
    slot: Slot;
    slotDate: string;
    address: Address;
    promo: PromoValidationResult | null;
    cartId: string;
    /** What is being bought: part of the order the idempotency key stands for. */
    items: readonly Pick<CartItem, 'testCode' | 'patientId'>[];
  }): Promise<{ success: boolean; bookingId?: string; error?: string }> => {
    try {
      setSubmitting(true);

      // 1. Pre-checkout partner availability check
      const validation = await paymentsApi.validate({
        cartId,
        zipcode: address.pincode,
        date: slotDate,
      });

      if (!validation.valid && validation.unavailable?.length > 0) {
        const unavailNames = validation.unavailable.map((u) => u.testName).join(', ');
        Alert.alert(
          'Tests Unavailable in Your Area',
          `The following tests cannot be serviced at pincode ${address.pincode}: ${unavailNames}. Please remove them from your cart to proceed.`,
        );
        return { success: false, error: 'Items unavailable' };
      }

      // 2. Initiate Payment & create booking on server. One key per order (cart, slot, items,
      // address, promo): a retry of the same order reuses it; a changed order gets a new one.
      // A key whose earlier booking ended is swapped for a fresh one (the server answers 409).
      const initRes = await sendWithCheckoutKey(
        () => keyForCheckout(cartId, slot.stm_id, { items, slotDate, addressId: address.id, promoCode: promo?.code }),
        () => forgetCheckoutKeys(cartId),
        (key) =>
          paymentsApi.initiate(
            {
              slot_id: slot.stm_id,
              slotLabel: slot.display_time || slot.slot_time,
              slotDate,
              addressId: address.id,
              promoCode: promo?.code,
            },
            key,
          ),
      );

      // 3. Handle zero-amount booking (e.g. 100% promo coverage)
      if (initRes.status === 'confirmed' || initRes.amount === 0) {
        await forgetCheckoutKeys(cartId);
        await cartApi.clear().catch(() => {});
        return { success: true, bookingId: initRes.bookingId };
      }

      // 4. Open Razorpay Gateway
      if (!initRes.keyId || !initRes.razorpayOrderId) {
        throw new Error('Payment configuration missing from server');
      }

      const outcome = await openCheckout({
        keyId: initRes.keyId,
        orderId: initRes.razorpayOrderId,
        amountPaise: initRes.amount,
        description: `Diagnostic Tests Home Pickup (${slotDate})`,
        prefill: {
          name: user?.name || undefined,
          contact: user?.mobile || undefined,
          email: user?.email || undefined,
        },
      });

      if (outcome.kind !== 'paid') {
        const message =
          outcome.kind === 'could_not_open'
            ? 'Razorpay checkout requires a standalone build or dev client.'
            : outcome.kind === 'failed'
              ? outcome.message
              : 'Payment was dismissed.';
        Alert.alert('Payment Not Completed', message);
        return { success: false, error: message };
      }

      // 5. Verify payment signature with server
      try {
        await paymentsApi.verify({
          bookingId: initRes.bookingId,
          razorpay_payment_id: outcome.payment.razorpay_payment_id,
          razorpay_order_id: outcome.payment.razorpay_order_id,
          razorpay_signature: outcome.payment.razorpay_signature,
        });
      } catch (verifyError) {
        reportError(verifyError, { area: 'payment', tags: { flow: 'tests', stage: 'verify' } });
        throw verifyError;
      }

      // 6. Settled: the next booking gets a new key. Then clear the cart.
      await forgetCheckoutKeys(cartId);
      await cartApi.clear().catch(() => {});

      return { success: true, bookingId: initRes.bookingId };
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message || err?.message || 'Checkout failed. Please try again.';
      Alert.alert('Checkout Error', msg);
      return { success: false, error: msg };
    } finally {
      setSubmitting(false);
    }
  };

  return { startCheckout, submitting };
}
