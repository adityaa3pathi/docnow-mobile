// Ported from docnowtesting/client/src/components/consult/PromoBox.tsx (web P6, PR #41).
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Fonts, Radius, Space, Type } from '@/constants/theme';
import { consult, friendlyError } from '@/lib/consult/api';
import { formatPaise } from '@/lib/consult/format';
import type { ConsultPromoQuote } from '@/lib/consult/types';

interface Props {
  doctorId: string;
  slotId: string;
  applied: ConsultPromoQuote | null;
  onChange: (quote: ConsultPromoQuote | null) => void;
  /** While a booking is being made, or a try with an unknown outcome must be retried as it was. */
  disabled?: boolean;
  /** Told while a code is being checked, so Pay can wait for the price. */
  onCheckingChange?: (checking: boolean) => void;
  /** Bump to read the offered codes again (after the booking refused one). */
  refreshKey?: number;
}

/**
 * "Promo code" on Review and pay. Apply asks the server what the code takes off this doctor's fee;
 * nothing is used up until the booking is made. Codes the patient can use with this doctor are
 * offered as one-tap chips.
 */
export function PromoBox({ doctorId, slotId, applied, onChange, disabled, onCheckingChange, refreshKey = 0 }: Props) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<ConsultPromoQuote[]>([]);
  // A check that answers after Pay was pressed must not change how that try is paid.
  const disabledRef = useRef(disabled);
  const checkingRef = useRef(onCheckingChange);
  useEffect(() => {
    disabledRef.current = disabled;
    checkingRef.current = onCheckingChange;
  }, [disabled, onCheckingChange]);

  useEffect(() => {
    let alive = true;
    consult
      .promos(doctorId)
      .then((list) => { if (alive) setOffers(Array.isArray(list) ? list : []); })
      .catch(() => { /* the box still works by typing */ });
    return () => {
      alive = false;
    };
  }, [doctorId, refreshKey]);

  async function apply(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code || busy || disabled) return;
    setBusy(true);
    checkingRef.current?.(true);
    setError(null);
    try {
      const quote = await consult.checkPromo(code, slotId);
      if (disabledRef.current) return;
      onChange(quote);
      setInput('');
    } catch (e) {
      if (disabledRef.current) return;
      onChange(null);
      setError(friendlyError(e));
    } finally {
      setBusy(false);
      checkingRef.current?.(false);
    }
  }

  const off = disabled || busy;
  return (
    <View style={styles.card} testID="promo-box">
      <Text style={styles.title} accessibilityRole="header">Promo code</Text>
      {applied ? (
        <View style={styles.applied}>
          <View style={styles.flex}>
            <Text style={styles.appliedCode}>
              {applied.code} applied: {formatPaise(applied.discountPaise)} off
            </Text>
            {applied.description ? <Text style={styles.muted} numberOfLines={2}>{applied.description}</Text> : null}
          </View>
          <Pressable
            onPress={() => onChange(null)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`Remove the promo code ${applied.code}`}
            accessibilityState={{ disabled: !!disabled }}
            style={[styles.remove, disabled && styles.off]}>
            <Text style={styles.removeText}>Remove</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.row}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={(t) => setInput(t.toUpperCase())}
              onSubmitEditing={() => void apply(input)}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              maxLength={40}
              editable={!disabled}
              returnKeyType="done"
              placeholder="Enter code"
              placeholderTextColor={Colors.inkSubtle}
              accessibilityLabel="Promo code"
              testID="promo-input"
            />
            <Pressable
              onPress={() => void apply(input)}
              disabled={off || !input.trim()}
              accessibilityRole="button"
              accessibilityLabel="Apply the promo code"
              accessibilityState={{ busy, disabled: off || !input.trim() }}
              style={({ pressed }) => [styles.apply, pressed && styles.applyPressed, (off || !input.trim()) && styles.off]}>
              {busy ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.applyText}>Apply</Text>}
            </Pressable>
          </View>
          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          {offers.length > 0 ? (
            <View style={styles.chips} accessibilityLabel="Codes you can use">
              {offers.map((o) => (
                <Pressable
                  key={o.code}
                  onPress={() => void apply(o.code)}
                  disabled={off}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${o.code}, ${formatPaise(o.discountPaise)} off`}
                  accessibilityState={{ disabled: !!off }}
                  style={[styles.chip, off && styles.off]}>
                  <Text style={styles.chipText}>
                    {o.code} · {formatPaise(o.discountPaise)} off
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Space[3], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink },
  flex: { flex: 1, gap: Space[1] },
  row: { flexDirection: 'row', gap: Space[2] },
  input: {
    ...Type.body,
    flex: 1,
    minHeight: 44,
    paddingHorizontal: Space[3],
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
    color: Colors.ink,
  },
  apply: { minHeight: 44, minWidth: 72, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Space[4], borderRadius: Radius.md, backgroundColor: Colors.primary },
  applyPressed: { backgroundColor: Colors.primaryHover },
  applyText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.onPrimary },
  off: { opacity: 0.5 },
  error: { ...Type.small, color: Colors.dangerInk },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space[2] },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Space[3],
    borderRadius: Radius.full,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.primary,
  },
  chipText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
  applied: { flexDirection: 'row', alignItems: 'center', gap: Space[3], padding: Space[3], borderRadius: Radius.md, backgroundColor: Colors.primarySoft },
  appliedCode: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.ink },
  muted: { ...Type.small, color: Colors.inkMuted },
  remove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Space[2] },
  removeText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
});
