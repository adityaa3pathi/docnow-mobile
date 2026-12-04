import { FlaskConical, type LucideIcon, RefreshCw, WifiOff } from 'lucide-react-native';
import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function EmptyState({
  icon: Icon = FlaskConical,
  title,
  subtitle,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  style,
}: EmptyStateProps) {
  return (
    <View style={[styles.container, style]}>
      {/* Layered rings give the icon a lightweight "illustration" feel */}
      <View style={styles.ringOuter}>
        <View style={styles.ringInner}>
          <Icon size={40} color={Colors.primary} />
        </View>
      </View>

      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

      {actionLabel && onAction ? (
        <Pressable
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          onPress={onAction}>
          <Text style={styles.primaryBtnText}>{actionLabel}</Text>
        </Pressable>
      ) : null}

      {secondaryLabel && onSecondaryAction ? (
        <Pressable
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onSecondaryAction}>
          <Text style={styles.secondaryBtnText}>{secondaryLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

interface ErrorRetryStateProps {
  title?: string;
  message?: string;
  onRetry: () => void;
  retrying?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ErrorRetryState({
  title = 'Couldn’t load this right now',
  message = 'Please check your internet connection and try again.',
  onRetry,
  retrying = false,
  style,
}: ErrorRetryStateProps) {
  return (
    <View style={[styles.container, style]}>
      <View style={styles.errorCard}>
        <View style={styles.errorIconWrap}>
          <WifiOff size={28} color={Colors.primary} />
        </View>
        <Text style={styles.errorTitle} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.errorMessage}>{message}</Text>
        <Pressable
          style={({ pressed }) => [styles.retryBtn, (pressed || retrying) && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ busy: retrying, disabled: retrying }}
          disabled={retrying}
          onPress={onRetry}>
          {retrying ? (
            <ActivityIndicator color={Colors.primary} size="small" />
          ) : (
            <>
              <RefreshCw size={16} color={Colors.primary} />
              <Text style={styles.retryBtnText}>Try again</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  ringOuter: {
    width: 120,
    height: 120,
    borderRadius: Radius.full,
    backgroundColor: Colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringInner: {
    width: 84,
    height: 84,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginTop: 20,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: Fonts.regular, fontSize: 14,
    color: Colors.mutedForeground,
    marginTop: 8,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
  primaryBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 24,
    paddingVertical: 14,
    marginTop: 24,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  primaryBtnText: {
    color: Colors.primaryForeground,
    fontSize: 15,
    fontFamily: Fonts.bold,
  },
  secondaryBtn: {
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    color: Colors.primary,
    fontSize: 14,
    fontFamily: Fonts.semibold,
  },
  pressed: {
    opacity: 0.75,
  },
  errorCard: {
    alignSelf: 'stretch',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 24,
  },
  errorIconWrap: {
    width: 64,
    height: 64,
    borderRadius: Radius.full,
    backgroundColor: Colors.destructiveTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: {
    fontSize: 16,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginTop: 14,
    textAlign: 'center',
  },
  errorMessage: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.mutedForeground,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 18,
  },
  retryBtn: {
    marginTop: 18,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: Radius.md,
    paddingVertical: 11,
    paddingHorizontal: 28,
    minWidth: 150,
    minHeight: 44,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    alignItems: 'center',
  },
  retryBtnText: {
    color: Colors.primary,
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
});
