import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View, Platform } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { fetchAppConfig, updateVerdict } from '@/lib/app-update';

export const APP_CONFIG_KEY = ['app-config'] as const;

/**
 * Shows the "Please update" screen instead of the app when the server says this build is too old.
 * Asks at launch and on each return to the foreground. Until it answers, or if it can't be reached,
 * the app runs as normal.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data, refetch, isFetching } = useQuery({
    queryKey: APP_CONFIG_KEY,
    queryFn: ({ signal }) => fetchAppConfig(signal),
    retry: 1,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  // Back in front: the minimum may have been raised while the app slept.
  useAppActive(() => void queryClient.invalidateQueries({ queryKey: APP_CONFIG_KEY }));

  const verdict = updateVerdict(data);
  if (!verdict.required) return <>{children}</>;
  return <UpdateRequired storeUrl={verdict.storeUrl} checking={isFetching} onCheckAgain={() => void refetch()} />;
}

export function UpdateRequired({ storeUrl, checking, onCheckAgain }: { storeUrl: string | null; checking: boolean; onCheckAgain: () => void }) {
  const [openFailed, setOpenFailed] = useState(false);
  // This screen can replace the app before the splash was hidden.
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  // With no link the phone decides: an Android user is never sent to the App Store.
  const store = storeUrl ? (storeUrl.includes('apple.com') ? 'the App Store' : 'the Play Store') : Platform.OS === 'ios' ? 'the App Store' : 'the Play Store';
  const open = () => {
    if (!storeUrl) return;
    setOpenFailed(false);
    Linking.openURL(storeUrl).catch(() => setOpenFailed(true));
  };

  return (
    <View style={styles.wrap} accessibilityRole="alert" testID="update-required">
      <Text style={styles.title} accessibilityRole="header">
        Please update DocNow
      </Text>
      <Text style={styles.text}>
        This version of the app is no longer supported. Update to the latest version to keep booking tests and consultations.
      </Text>
      {storeUrl ? (
        <Pressable onPress={open} style={styles.button} accessibilityRole="button" accessibilityLabel="Update now" testID="update-open-store">
          <Text style={styles.buttonText}>Update now</Text>
        </Pressable>
      ) : (
        <Text style={styles.text}>Open {store} and update DocNow.</Text>
      )}
      {openFailed ? <Text style={styles.text}>Could not open {store}. Open it yourself and search for DocNow.</Text> : null}
      <Pressable
        onPress={onCheckAgain}
        disabled={checking}
        style={styles.link}
        accessibilityRole="button"
        accessibilityLabel="Check again"
        testID="update-check-again"
      >
        <Text style={styles.linkText}>{checking ? 'Checking…' : 'Check again'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: Colors.background },
  title: { fontSize: 20, fontFamily: Fonts.bold, color: Colors.foreground, textAlign: 'center' },
  text: { textAlign: 'center', color: Colors.mutedForeground, maxWidth: 360 },
  button: { marginTop: 8, paddingHorizontal: 24, paddingVertical: 14, borderRadius: Radius.lg, backgroundColor: Colors.primary },
  buttonText: { color: Colors.primaryForeground, fontFamily: Fonts.bold, fontSize: 16 },
  link: { paddingHorizontal: 16, paddingVertical: 12 },
  linkText: { color: Colors.primary, fontFamily: Fonts.semibold },
});
