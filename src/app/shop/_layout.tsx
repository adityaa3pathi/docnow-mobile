import { Stack } from 'expo-router';

import { routeErrorBoundary } from '@/components/error-fallback';
import { Colors, Fonts } from '@/constants/theme';

/**
 * A crash in the cart or checkout stays here. The checkout's idempotency key is kept on the phone
 * per cart and slot, so after Retry, Pay returns the same order instead of charging again.
 */
export const ErrorBoundary = routeErrorBoundary('checkout', 'This screen stopped working. Your cart and any payment are saved, so Retry picks up where you left off without charging you again.');

export default function ShopLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerTintColor: Colors.primary,
        headerTitleStyle: { color: Colors.ink, fontFamily: Fonts.semibold },
        headerStyle: { backgroundColor: Colors.surface },
        headerShadowVisible: false,
        headerBackTitle: 'Back',
      }}>
      {/* The product page opens on a purple band, so its header joins it. */}
      <Stack.Screen
        name="product/[slug]"
        options={{ title: '', headerStyle: { backgroundColor: Colors.primaryHover }, headerTintColor: Colors.onPrimary }}
      />
      <Stack.Screen name="cart" options={{ title: 'Cart' }} />
      {/* The order is placed by the time this opens, so there is nothing to go back to. */}
      <Stack.Screen name="result" options={{ title: 'Your order', headerBackVisible: false }} />
    </Stack>
  );
}
