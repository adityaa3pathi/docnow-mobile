import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { reportError, type ReportArea } from '@/lib/report';

/** Each error object is reported once, however often its fallback re-renders or remounts. */
const reported = new WeakSet<object>();

export function reportBoundaryError(error: unknown, area: ReportArea, componentStack?: string) {
    if (error && typeof error === 'object') {
        if (reported.has(error)) return;
        reported.add(error);
    }
    reportError(error, { area, level: 'fatal', tags: { boundary: area }, componentStack });
}

export interface ErrorFallbackProps {
    error: unknown;
    onRetry: () => void;
    area: ReportArea;
    /** What happened to the person's work, in one or two sentences. */
    body?: string;
    /** A second way out next to Retry (Leave call). */
    secondary?: { label: string; onPress: () => void };
    /** False when the boundary already reported (it has React's component stack). */
    report?: boolean;
    /** Over the dark call screen. */
    dark?: boolean;
}

/**
 * "Something went wrong" with a Retry button, in the app's colours. Uses no custom font, so it also
 * works when the crash happened before Inter loaded.
 */
export function ErrorFallback({ error, onRetry, area, body, secondary, report = true, dark }: ErrorFallbackProps) {
    const insets = useSafeAreaInsets();
    useEffect(() => {
        if (report) reportBoundaryError(error, area);
    }, [error, area, report]);

    return (
        <ScrollView
            style={[styles.flex, dark && styles.dark]}
            contentContainerStyle={[styles.center, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
            testID={`error-fallback-${area}`}>
            <View style={styles.card} accessibilityRole="alert">
                <Text style={styles.title} accessibilityRole="header">
                    Something went wrong
                </Text>
                <Text style={styles.body}>{body ?? 'This screen stopped working. Your details are safe. Please try again.'}</Text>
                <Pressable testID="error-retry" onPress={onRetry} style={({ pressed }) => [styles.retry, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Retry">
                    <Text style={styles.retryText}>Retry</Text>
                </Pressable>
                {secondary ? (
                    <Pressable
                        testID="error-secondary"
                        onPress={secondary.onPress}
                        style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={secondary.label}>
                        <Text style={styles.secondaryText}>{secondary.label}</Text>
                    </Pressable>
                ) : null}
            </View>
        </ScrollView>
    );
}

/** An expo-router `ErrorBoundary` export for a route or layout. */
export function routeErrorBoundary(area: ReportArea, body?: string) {
    function ErrorBoundary({ error, retry }: ErrorBoundaryProps): ReactNode {
        return <ErrorFallback error={error} area={area} body={body} onRetry={() => void retry()} />;
    }
    return ErrorBoundary;
}

const styles = StyleSheet.create({
    flex: { flex: 1, backgroundColor: Colors.background },
    dark: { backgroundColor: '#0F172A' },
    center: { flexGrow: 1, justifyContent: 'center', padding: 24 },
    card: { gap: 12, padding: 24, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card, alignItems: 'stretch' },
    title: { fontSize: 20, lineHeight: 28, fontFamily: Fonts.bold, color: Colors.ink, textAlign: 'center' },
    body: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 22, color: Colors.inkMuted, textAlign: 'center' },
    retry: { minHeight: 48, marginTop: 8, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, backgroundColor: Colors.primary },
    retryText: { fontSize: 16, fontFamily: Fonts.bold, color: Colors.onPrimary },
    secondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
    secondaryText: { fontSize: 16, fontFamily: Fonts.bold, color: Colors.ink },
    pressed: { opacity: 0.85 },
});
