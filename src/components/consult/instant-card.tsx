import { router } from 'expo-router';
import { Zap } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Colors, Radius, Type } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { instant } from '@/lib/consult/api';
import { formatPaise } from '@/lib/consult/format';
import { AVAILABILITY_REFRESH_MS, docsOnline, feeRange } from '@/lib/consult/instant';
import { nextFreeLabel } from '@/lib/consult/time';
import type { InstantAvailability } from '@/lib/consult/types';

/**
 * "Consult a Doc now" on the Consult tab: how many Docs are online and the fee range. With nobody
 * online it points at the next bookable GP time. Hidden until the first answer, and when the
 * server has no GP specialty (or no instant consults at all).
 */
export function InstantCard() {
  const [a, setA] = useState<InstantAvailability | null>(null);
  const active = useAppActive();
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const load = () => instant.availability().then((r) => { if (alive) setA(r); }).catch(() => { /* the card stays as it was */ });
    load();
    const t = setInterval(load, AVAILABILITY_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [active]);
  if (!a?.specialty) return null;

  const fees = feeRange(a);
  if (a.online > 0) {
    return (
      <View style={styles.card} testID="instant-card" accessibilityLiveRegion="polite">
        <View style={styles.titleRow}>
          <PulseDot color={Colors.success} />
          <Text style={styles.title}>{docsOnline(a.online)}</Text>
        </View>
        <Text style={styles.body}>We connect you to the first Doc who is free.{fees ? ` Fee ${fees}, shown before you pay.` : ''}</Text>
        <Pressable style={styles.button} onPress={() => router.push('/consult/now')} accessibilityRole="button" accessibilityLabel="Consult a Doc now">
          <Zap size={16} color={Colors.onPrimary} />
          <Text style={styles.buttonText}>Consult a Doc now</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.card} testID="instant-card" accessibilityLiveRegion="polite">
      <Text style={styles.title}>No Doc is free right now</Text>
      <Text style={styles.body}>
        {a.nextSlot
          ? `Next available: ${nextFreeLabel(a.nextSlot.startsAt)} with ${a.nextSlot.doctorName} · ${formatPaise(a.nextSlot.feePaise)}`
          : 'Book a time with any doctor below.'}
      </Text>
      {a.nextSlot ? (
        <Pressable
          style={[styles.button, styles.soft]}
          onPress={() => router.push({ pathname: '/consult/doctor/[id]', params: { id: a.nextSlot!.doctorId } })}
          accessibilityRole="button"
          accessibilityLabel={`Book a time with ${a.nextSlot.doctorName}`}>
          <Text style={[styles.buttonText, styles.softText]}>Book a time</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, marginHorizontal: 16, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: Radius.md, backgroundColor: Colors.primary },
  buttonText: { ...Type.bodyStrong, color: Colors.onPrimary },
  soft: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.borderStrong },
  softText: { color: Colors.primary },
});
