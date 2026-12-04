import { Stack } from 'expo-router';

import { routeErrorBoundary } from '@/components/error-fallback';
import { gateScreens } from '@/components/feature-gate';
import { Colors, Fonts } from '@/constants/theme';

/**
 * Every consult screen (deep links and push taps included) sits behind the consult flag. The gate
 * is per screen, so the Stack stays mounted (and a cold-start link keeps its route) while flags load.
 */
const consultGate = gateScreens('consult');

/**
 * A crash in booking, payment or a booking page stays inside consult. Retry re-renders from what
 * is saved on the phone (the booking and its idempotency key), so paying again reuses the same
 * booking instead of making a second one.
 */
export const ErrorBoundary = routeErrorBoundary('payment', 'This screen stopped working. Your booking and any payment are saved, so Retry picks up where you left off without charging you again.');

export default function ConsultLayout() {
  return (
    <Stack
      screenLayout={consultGate}
      screenOptions={{
        headerShown: true,
        headerTintColor: Colors.primary,
        // Inter semibold is the heaviest face DESIGN.md allows for headings.
        headerTitleStyle: { color: Colors.ink, fontFamily: Fonts.semibold },
        headerStyle: { backgroundColor: Colors.surface },
        headerShadowVisible: false,
        headerBackTitle: 'Back',
      }}>
      {/* The doctor page opens on a purple band, so its header joins it. */}
      <Stack.Screen
        name="doctor/[id]"
        options={{ title: '', headerStyle: { backgroundColor: Colors.primaryHover }, headerTintColor: Colors.onPrimary }}
      />
      <Stack.Screen name="book" options={{ title: 'Review and pay' }} />
      <Stack.Screen name="now" options={{ title: 'Consult a Doc now' }} />
      <Stack.Screen name="booking/[id]" options={{ title: 'Booking' }} />
      <Stack.Screen name="my" options={{ title: 'My consultations' }} />
      <Stack.Screen name="prescription/[id]" options={{ title: 'Prescription' }} />
    </Stack>
  );
}
