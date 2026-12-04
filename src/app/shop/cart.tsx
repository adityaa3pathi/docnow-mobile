import { useLocalSearchParams } from 'expo-router';

import { CartCheckout } from '@/components/checkout/cart-checkout';

/** The cart opened from a product, chat card or prescription; `addressId` picks checkout's starting address. */
export default function CartScreen() {
    const { addressId } = useLocalSearchParams<{ addressId?: string }>();
    return <CartCheckout startAddressId={addressId || undefined} />;
}
