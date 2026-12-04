import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ConsultAppWide } from '@/components/consult-app-wide';
import { ErrorScreen } from '@/components/error-screen';
import { NotificationToast } from '@/components/notifications/notification-toast';
import { useNotifications } from '@/hooks/useNotifications';
import { apiConfigured } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth';
import { FeaturesProvider } from '@/lib/features';
import { LocationProvider } from '@/lib/location/context';
import { initMonitoring, setMonitoringUser } from '@/lib/monitoring';
import { CartProvider } from '@/lib/tests/cart-context';

// Started before anything renders, so a crash on the first screen is still reported.
initMonitoring();
SplashScreen.preventAutoHideAsync().catch(() => {});
const queryClient = new QueryClient();

function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.config} accessibilityRole="alert">
      <Text style={styles.configTitle}>Cannot reach DocNow</Text>
      <Text style={styles.configText}>Check your internet connection. You are still signed in.</Text>
      <Pressable onPress={onRetry} style={styles.retry} accessibilityRole="button" accessibilityLabel="Try again">
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

function Routes() {
  const { user, loading, offline, retry } = useAuth();
  const queryClient = useQueryClient();
  const notifications = useNotifications(user?.id ?? null);

  // The next account on this phone must never see the last one's cached bookings.
  useEffect(() => {
    if (!user) queryClient.clear();
  }, [user, queryClient]);

  // Crash reports carry the account id only, so a report can be matched to a support request.
  const userId = user?.id ?? null;
  useEffect(() => {
    setMonitoringUser(userId);
  }, [userId]);

  useEffect(() => {
    if (!loading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [loading]);

  if (loading) return null;
  if (!user && offline) return <Offline onRetry={retry} />;

  return (
    <>
      {/* Booking resume, the allergy question and, for approved GPs, the instant desk: only while consult is on. */}
      <ConsultAppWide userId={user?.id ?? null}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="account" />
          <Stack.Screen name="consult" />
          <Stack.Screen name="doctor" />
          <Stack.Screen name="tests" />
          <Stack.Screen name="records" />
          <Stack.Screen name="shop" />
          <Stack.Screen name="lab" />
          <Stack.Screen name="support" />
          <Stack.Screen name="location" />
        </Stack.Protected>
        {/* Info pages carry no personal data, so they stay reachable either side of sign-in. */}
        <Stack.Screen name="info" />
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        {/* Family call links work signed in or not: the link itself is the invitation. */}
        <Stack.Screen name="call/[token]" />
      </Stack>
      </ConsultAppWide>
      <NotificationToast toast={notifications.toast} onOpen={notifications.openToast} onDismiss={notifications.dismissToast} />
    </>
  );
}

/** A build without its server address would show "check your connection" on every screen. */
function MissingConfig() {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);
  return (
    <View style={styles.config}>
      <Text style={styles.configTitle}>This app build is not set up</Text>
      <Text style={styles.configText}>EXPO_PUBLIC_API_URL was not set when this build was made. Rebuild with it set.</Text>
    </View>
  );
}

export default function RootLayout() {
  // The splash stays up until Inter is ready; a font that fails to load falls back to the system face.
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  if (!apiConfigured) return <MissingConfig />;
  if (!fontsLoaded && !fontError) return null;
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <LocationProvider>
          <CartProvider>
            <StatusBar style="dark" />
            <FeaturesProvider>
              <Routes />
            </FeaturesProvider>
          </CartProvider>
        </LocationProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

/** Last line of defence: any crash not caught by a screen's own boundary shows this instead of closing the app. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorScreen {...props} area="root" />;
}

const styles = StyleSheet.create({
  config: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  configTitle: { fontSize: 18, fontWeight: '700' },
  configText: { textAlign: 'center' },
  retry: { marginTop: 12, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: '#4b2192' },
  retryText: { color: '#fff', fontWeight: '700' },
});
