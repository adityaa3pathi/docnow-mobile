import { Stack } from 'expo-router';

import { routeErrorBoundary } from '@/components/error-fallback';

/** A crash in test booking or checkout shows Retry instead of closing the app. */
export const ErrorBoundary = routeErrorBoundary('checkout', 'This screen stopped working. Your cart is saved. Please try again.');

export default function TestsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="explore" />
      <Stack.Screen name="cart" />
      <Stack.Screen name="[code]" />
      <Stack.Screen name="checkout" />
      <Stack.Screen name="confirmation" />
      <Stack.Screen name="bookings" />
    </Stack>
  );
}
