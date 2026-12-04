import { Moon, Sun, Sunrise } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { SlotPillsSkeleton } from '@/components/tests/test-card-skeleton';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { hapticImpact, hapticNotify, ImpactFeedbackStyle, NotificationFeedbackType } from '@/lib/haptics';
import { addressesApi, locationApi, slotsApi } from '@/lib/tests/api';
import type { Address, Slot } from '@/lib/tests/types';

function withTimeout<T>(promise: Promise<T>, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('geocode timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// Countdown switches to the warning treatment once this many seconds remain
const EXPIRING_SOON_SECONDS = 180;
/** How long the lab partner holds a frozen slot. */
const HOLD_SECONDS = 15 * 60;
/** When a hold taken now runs out, as a clock time. */
const holdEndsAt = () => Date.now() + HOLD_SECONDS * 1000;

export type SlotPeriod = 'morning' | 'afternoon' | 'evening';

/** Start hour (0–23) from `slot_time` ("17:00"), else from `display_time` ("5:00 PM - 6:00 PM"). */
function startHour(s: Slot): number | null {
  const h24 = /^(\d{1,2}):\d{2}/.exec(s.slot_time?.trim() ?? '');
  if (h24) return Number(h24[1]);
  const h12 = /^(\d{1,2})(?::\d{2})?\s*([ap])\.?m/i.exec(s.display_time?.trim() ?? '');
  if (!h12) return null;
  const h = Number(h12[1]) % 12;
  return h12[2].toLowerCase() === 'p' ? h + 12 : h;
}

/** Morning before 12, afternoon 12–4 PM, evening from 4 PM, by the slot's start hour. */
export function slotPeriod(s: Slot): SlotPeriod {
  const h = startHour(s);
  if (h === null) return 'afternoon';
  if (h < 12) return 'morning';
  return h < 16 ? 'afternoon' : 'evening';
}

interface Props {
  address: Address;
  selectedSlot: Slot | null;
  onSlotSelect: (slot: Slot, slotDate: string) => void;
}

export function SlotPicker({ address, selectedSlot, onSlotSelect }: Props) {
  // Generate 7-day rolling window: today to today + 6 days
  const dateOptions = useMemo(() => {
    const list = [];
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;

      const dayName = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'short' });
      const monthDay = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });

      list.push({ dateStr, dayName, monthDay });
    }
    return list;
  }, []);

  const [selectedDate, setSelectedDate] = useState(dateOptions[0].dateStr);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // 15-minute slot lock countdown. It counts to a fixed deadline, not by ticks: intervals pause
  // while the app is in the background (paying in a UPI app), and ticks would then fall behind.
  const [frozenSlotId, setFrozenSlotId] = useState<string | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  const refrozen = useRef(false);

  // Fetch slots whenever selectedDate or address changes
  useEffect(() => {
    if (!address?.pincode) return;
    let cancelled = false;

    async function loadSlots() {
      try {
        setLoading(true);
        setLoadFailed(false);

        let finalLat = address.lat;
        let finalLong = address.long;

        // Auto-geocode if coordinates are missing from the address
        if (!finalLat || !finalLong) {
          try {
            const geoRes = await withTimeout(locationApi.geocode(address.pincode), 8000);
            if (geoRes?.lat && geoRes?.long) {
              finalLat = geoRes.lat;
              finalLong = geoRes.long;
              // Persist coordinates back to address for future bookings
              addressesApi.patchCoords(address.id, finalLat, finalLong).catch(() => {});
            }
          } catch {
            // Geocoding failed or timed out, fallback to Delhi coords below
          }
        }

        const res = await slotsApi.list({
          lat: finalLat || '28.6139',
          long: finalLong || '77.2090',
          zipcode: address.pincode,
          date: selectedDate,
        });

        if (!cancelled) {
          setSlots(res.slots || []);
        }
      } catch {
        if (!cancelled) {
          setSlots([]);
          setLoadFailed(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadSlots();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, address?.id, address?.pincode, address?.lat, address?.long, reloadKey]);

  // Each tick reads the clock, so the first tick after the app returns shows the true time left.
  useEffect(() => {
    if (!frozenSlotId || deadline === null) return;
    const tick = () => setSecondsRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [frozenSlotId, deadline]);

  // Silent re-freeze once 3 minutes or less remain (once per hold, even if 180 s was skipped in
  // the background), and release at zero.
  useEffect(() => {
    if (!frozenSlotId || secondsRemaining === null) return;

    if (secondsRemaining > 0 && secondsRemaining <= EXPIRING_SOON_SECONDS && !refrozen.current) {
      refrozen.current = true;
      slotsApi.freeze(frozenSlotId).catch(() => {});
    }

    if (secondsRemaining === 0) {
      Alert.alert('Slot Released', 'Your slot reservation has expired. Please select a slot again.');
      queueMicrotask(() => {
        setFrozenSlotId(null);
        setDeadline(null);
        setSecondsRemaining(null);
      });
    }
  }, [secondsRemaining, frozenSlotId]);

  const handlePickSlot = async (s: Slot) => {
    try {
      // Freeze slot with partner API
      await slotsApi.freeze(s.stm_id);
      refrozen.current = false;
      setFrozenSlotId(s.stm_id);
      setDeadline(holdEndsAt());
      setSecondsRemaining(HOLD_SECONDS);
      onSlotSelect(s, selectedDate);
      hapticImpact(ImpactFeedbackStyle.Medium);
    } catch (err: any) {
      hapticNotify(NotificationFeedbackType.Error);
      Alert.alert(
        'Slot Unavailable',
        err?.response?.data?.message || 'This slot is no longer available. Please select another time.',
      );
    }
  };

  // Group slots by time-of-day: Morning, Afternoon, Evening
  const { morning, afternoon, evening } = useMemo(() => {
    const morningSlots: Slot[] = [];
    const afternoonSlots: Slot[] = [];
    const eveningSlots: Slot[] = [];

    slots.forEach((s) => {
      const period = slotPeriod(s);
      if (period === 'morning') morningSlots.push(s);
      else if (period === 'evening') eveningSlots.push(s);
      else afternoonSlots.push(s);
    });

    return { morning: morningSlots, afternoon: afternoonSlots, evening: eveningSlots };
  }, [slots]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const expiringSoon = secondsRemaining !== null && secondsRemaining <= EXPIRING_SOON_SECONDS;

  return (
    <View style={styles.container}>
      {/* 15-Minute Lock Banner */}
      {secondsRemaining !== null && (
        <View style={[styles.timerBanner, expiringSoon && styles.timerBannerWarning]}>
          {expiringSoon ? (
            <Text testID="slot-freeze-countdown" style={[styles.timerText, styles.timerTextWarning]}>
              Expiring Soon: <Text style={styles.timerBold}>{formatTimer(secondsRemaining)}</Text>
            </Text>
          ) : (
            <Text testID="slot-freeze-countdown" style={styles.timerText}>
              Slot reserved for <Text style={styles.timerBold}>{formatTimer(secondsRemaining)}</Text>
            </Text>
          )}
        </View>
      )}

      {/* Date Horizontal Selector */}
      <Text style={styles.sectionTitle}>Select Sample Collection Date</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.dateScroll}>
        {dateOptions.map((opt) => {
          const isSelected = opt.dateStr === selectedDate;
          return (
            <Pressable
              accessibilityRole="button"
              key={opt.dateStr}
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${opt.dayName}, ${opt.monthDay}`}
              onPress={() => {
                setSelectedDate(opt.dateStr);
                setFrozenSlotId(null);
                setDeadline(null);
                setSecondsRemaining(null);
              }}
              style={[styles.dateCard, isSelected && styles.dateCardActive]}>
              <Text style={[styles.dayName, isSelected && styles.textActive]}>{opt.dayName}</Text>
              <Text style={[styles.monthDay, isSelected && styles.textActive]}>{opt.monthDay}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Slots Section */}
      <Text style={styles.sectionTitle}>Select 1-Hour Time Window</Text>

      {loading ? (
        <View testID="slots-loading" style={styles.slotsContainer}>
          <SlotPillsSkeleton count={6} />
        </View>
      ) : loadFailed ? (
        <View testID="slots-error" style={styles.emptyBox} accessibilityLiveRegion="polite">
          <Text style={styles.emptyText}>Couldn’t load times for this date. Check your connection and try again.</Text>
          <Pressable
            testID="slots-retry"
            onPress={() => setReloadKey((k) => k + 1)}
            style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.8 }]}
            accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : slots.length === 0 ? (
        <View testID="slots-empty" style={styles.emptyBox}>
          <Text style={styles.emptyText}>No slots available for this date. Please pick another date.</Text>
        </View>
      ) : (
        <View style={styles.slotsContainer}>
          {/* Morning Slots */}
          {morning.length > 0 && (
            <View style={styles.group}>
              <View style={styles.groupHead}>
                <Sunrise size={16} color={Colors.mutedForeground} />
                <Text style={styles.groupTitle}>Morning (6:00 AM – 12:00 PM)</Text>
              </View>
              <View style={styles.slotGrid}>
                {morning.map((s) => {
                  const isSelected = selectedSlot?.stm_id === s.stm_id;
                  const isFasting = s.slot_time.startsWith('06') || s.slot_time.startsWith('07') || s.slot_time.startsWith('08');
                  return (
                    <Pressable
                      accessibilityRole="button"
                      key={s.stm_id}
                      accessibilityState={{ selected: isSelected }}
                      testID={`slot-${s.stm_id}`}
                      onPress={() => handlePickSlot(s)}
                      style={[styles.slotPill, isSelected && styles.slotPillActive]}>
                      <Text style={[styles.slotText, isSelected && styles.textActive]}>
                        {s.display_time || s.slot_time}
                      </Text>
                      {isFasting && (
                        <View style={[styles.fastingBadge, isSelected && styles.fastingBadgeActive]}>
                          <Text style={[styles.fastingText, isSelected && { color: '#fff' }]}>Fasting</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {/* Afternoon Slots */}
          {afternoon.length > 0 && (
            <View style={styles.group}>
              <View style={styles.groupHead}>
                <Sun size={16} color={Colors.mutedForeground} />
                <Text style={styles.groupTitle}>Afternoon (12:00 PM – 4:00 PM)</Text>
              </View>
              <View style={styles.slotGrid}>
                {afternoon.map((s) => {
                  const isSelected = selectedSlot?.stm_id === s.stm_id;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      key={s.stm_id}
                      accessibilityState={{ selected: isSelected }}
                      testID={`slot-${s.stm_id}`}
                      onPress={() => handlePickSlot(s)}
                      style={[styles.slotPill, isSelected && styles.slotPillActive]}>
                      <Text style={[styles.slotText, isSelected && styles.textActive]}>
                        {s.display_time || s.slot_time}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {/* Evening Slots */}
          {evening.length > 0 && (
            <View style={styles.group}>
              <View style={styles.groupHead}>
                <Moon size={16} color={Colors.mutedForeground} />
                <Text style={styles.groupTitle}>Evening (from 4:00 PM)</Text>
              </View>
              <View style={styles.slotGrid}>
                {evening.map((s) => {
                  const isSelected = selectedSlot?.stm_id === s.stm_id;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      key={s.stm_id}
                      accessibilityState={{ selected: isSelected }}
                      testID={`slot-${s.stm_id}`}
                      onPress={() => handlePickSlot(s)}
                      style={[styles.slotPill, isSelected && styles.slotPillActive]}>
                      <Text style={[styles.slotText, isSelected && styles.textActive]}>
                        {s.display_time || s.slot_time}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 12,
  },
  timerBanner: {
    backgroundColor: Colors.primaryTint,
    borderColor: Colors.primarySubtle,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
    alignItems: 'center',
  },
  timerBannerWarning: {
    backgroundColor: Colors.warningTint,
    borderColor: Colors.warning,
  },
  timerText: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.primary,
  },
  timerTextWarning: {
    color: Colors.warning,
  },
  timerBold: {
    fontFamily: Fonts.bold,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    marginBottom: 10,
    marginTop: 6,
  },
  dateScroll: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  dateCard: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    marginRight: 10,
    alignItems: 'center',
    minWidth: 85,
  },
  dateCardActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary,
  },
  dayName: {
    fontSize: 13,
    fontFamily: Fonts.semibold,
    color: Colors.foreground,
  },
  monthDay: {
    fontFamily: Fonts.regular, fontSize: 12,
    color: Colors.mutedForeground,
    marginTop: 3,
  },
  textActive: {
    color: '#fff',
    fontFamily: Fonts.semibold,
  },
  slotsContainer: {
    marginTop: 6,
  },
  group: {
    marginBottom: 16,
  },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  groupTitle: {
    fontSize: 13,
    fontFamily: Fonts.semibold,
    color: Colors.mutedForeground,
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  slotPill: {
    flexBasis: '48%',
    flexGrow: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotPillActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary,
  },
  slotText: {
    fontSize: 13,
    fontFamily: Fonts.semibold,
    color: Colors.foreground,
  },
  fastingBadge: {
    backgroundColor: Colors.amberTint,
    borderRadius: Radius.xs,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginTop: 4,
  },
  fastingBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  fastingText: {
    fontSize: 10,
    fontFamily: Fonts.bold,
    color: Colors.warning,
  },
  emptyBox: {
    padding: 24,
    borderRadius: Radius.md,
    backgroundColor: Colors.cardMuted,
    alignItems: 'center',
  },
  emptyText: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.mutedForeground,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 12,
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
  },
  retryText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
});
