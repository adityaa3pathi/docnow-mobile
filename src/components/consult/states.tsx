import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Type } from '@/constants/theme';

/**
 * The app's one loading look: a spinner over a short label. `inline` sits in a section; `screen`
 * fills the page and centres it. `safeArea` keeps a screen with no header clear of the status bar
 * and home indicator.
 */
export function LoadingBlock({
  label = 'Loading',
  variant = 'inline',
  safeArea = false,
}: {
  label?: string;
  variant?: 'inline' | 'screen';
  safeArea?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const text = label.replace(/\.+$|…$/, '');
  return (
    <View
      style={[styles.center, variant === 'screen' && styles.screen, safeArea && { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 }]}
      accessibilityRole="progressbar"
      accessibilityLabel={text}>
      <ActivityIndicator color={Colors.primary} size={variant === 'screen' ? 'large' : 'small'} />
      <Text style={styles.muted}>{text}…</Text>
    </View>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.title}>{title}</Text>
      {body ? <Text style={styles.muted}>{body}</Text> : null}
      {action}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.error} accessibilityRole="alert">
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? (
        <Pressable style={styles.retry} onPress={onRetry} accessibilityRole="button" accessibilityLabel="Try again">
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
  screen: { flex: 1, backgroundColor: Colors.surface },
  empty: { alignItems: 'center', gap: 8, padding: 24, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, borderStyle: 'dashed', backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink, textAlign: 'center' },
  muted: { ...Type.small, color: Colors.inkMuted, textAlign: 'center' },
  error: { alignItems: 'center', gap: 12, padding: 24, borderRadius: Radius.lg, backgroundColor: Colors.dangerSoft },
  errorText: { ...Type.bodyStrong, color: Colors.dangerInk, textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
  retryText: { ...Type.bodyStrong, color: Colors.ink },
});
