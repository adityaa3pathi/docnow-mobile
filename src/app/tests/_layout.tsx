import { Stack } from 'expo-router';

import { routeErrorBoundary } from '@/components/error-fallback';

/** Browsing and test pages. Checkout lives in /shop/cart (or the Cart tab); bookings in /lab. */
export const ErrorBoundary = routeErrorBoundary('checkout', 'This screen stopped working. Your cart is saved. Please try again.');

export default function TestsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="explore" />
      <Stack.Screen name="[code]" />
    </Stack>
  );
}
