// The only checkout file that touches AsyncStorage and expo-crypto, so tested files stay pure.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { checkoutAttemptKey, forgetCheckoutAttempts, type OrderContents } from './attempt';

/** The key for this exact order; the same order on a retry gets the same key. */
export const keyForCheckout = (cartId: string, slotId: string, order: OrderContents) =>
    checkoutAttemptKey(cartId, slotId, order, AsyncStorage, () => Crypto.randomUUID());

/** After an order is placed: forgets every key for the cart. */
export const forgetCheckoutKeys = (cartId: string) => forgetCheckoutAttempts(cartId, AsyncStorage);
