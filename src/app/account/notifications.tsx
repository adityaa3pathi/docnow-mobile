import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { Notice } from '@/components/doctor/ui';
import { CampaignSettings } from '@/components/notifications/campaign-settings';
import { NotificationPrompt } from '@/components/notifications/notification-prompt';
import { Colors, Radius, Space, Type, Fonts } from '@/constants/theme';
import { consult, friendlyError } from '@/lib/consult/api';
import { useFeatures } from '@/lib/features';
import { DOSE_SLOTS, clockLabel, slotWord, stepTime, type DoseSlot, type NotificationPreferences } from '@/lib/consult/medicineReminders';
import { gated } from '@/components/feature-gate';

export const NOTIFICATION_PREFS_KEY = ['account', 'notification-preferences'] as const;
const STEP = 15;

/**
 * Profile › Notifications: offers and service updates (P14, `CampaignSettings`), then the medicine
 * reminder master switch and the person's dose times (P12 S2). Each time moves in 15-minute steps
 * inside its band (the server keeps 23:00–05:00 quiet). Reminders themselves are turned on per
 * prescription, on the booking.
 */
function NotificationsScreen() {
  // Dark launch: offers and updates belong to push campaigns, reminders to consult. The page as a
  // whole is gated on either (its API 404s when both are off).
  const { consult, push_campaigns } = useFeatures();
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      {push_campaigns ? <CampaignSettings /> : null}
      {consult ? <ReminderSettings /> : null}
    </ScrollView>
  );
}

function ReminderSettings() {
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: NOTIFICATION_PREFS_KEY, queryFn: () => consult.notificationPreferences() });
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (prefs.isLoading) return <LoadingBlock variant="screen" label="Loading reminder settings" />;
  if (!prefs.data) {
    return <ErrorState message={prefs.error ? friendlyError(prefs.error) : 'We could not load your reminder settings.'} onRetry={() => void prefs.refetch()} />;
  }
  const p = prefs.data;

  async function save(what: string, body: Parameters<typeof consult.saveNotificationPreferences>[0]) {
    setSaving(what);
    setError(null);
    try {
      queryClient.setQueryData<NotificationPreferences>(NOTIFICATION_PREFS_KEY, await consult.saveNotificationPreferences(body));
      // Booking cards show the times; they read them again next time.
      void queryClient.invalidateQueries({ queryKey: ['consult', 'medicine-reminders'] });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(null);
    }
  }

  const step = (slot: DoseSlot, by: number) => {
    const next = stepTime(p.times[slot], by, p.bands[slot]);
    if (next) void save(slot, { times: { [slot]: next } });
  };

  return (
    <>
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.title}>Medicine reminders</Text>
            <Text style={styles.body}>A notification at each dose time, and one before a long course runs out. Turn them on for each prescription on its booking.</Text>
          </View>
          <Switch
            value={p.medicineRemindersOn}
            disabled={saving !== null}
            onValueChange={(on) => void save('switch', { medicineRemindersOn: on })}
            accessibilityLabel="Medicine reminders"
            aria-checked={p.medicineRemindersOn}
            trackColor={{ true: Colors.primary }}
            testID="medicine-reminders-switch"
          />
        </View>
      </View>

      {p.medicineRemindersOn ? (
        <NotificationPrompt title="Turn on notifications for reminders" body="Medicine reminders come as notifications. Turn them on so you get them." />
      ) : null}
      <View style={[styles.card, !p.medicineRemindersOn && styles.dim]}>
        <Text style={styles.title} accessibilityRole="header">Dose times</Text>
        {DOSE_SLOTS.map((slot) => {
          const word = slotWord(slot);
          const time = p.times[slot];
          const earlier = stepTime(time, -STEP, p.bands[slot]);
          const later = stepTime(time, STEP, p.bands[slot]);
          // Times can be set while reminders are off, ready for when they go back on.
          const off = saving !== null;
          return (
            <View key={slot} style={styles.timeRow} testID={`time-${slot}`}>
              <View style={styles.rowText}>
                <Text style={styles.slot}>{word[0]!.toUpperCase() + word.slice(1)}</Text>
                <Text style={styles.small}>{clockLabel(p.bands[slot].from)} to {clockLabel(p.bands[slot].to)}</Text>
              </View>
              <Pressable
                style={[styles.stepBtn, (!earlier || off) && styles.stepOff]}
                disabled={!earlier || off}
                onPress={() => step(slot, -STEP)}
                accessibilityRole="button"
                accessibilityLabel={`${word} ${STEP} minutes earlier`}>
                <Text style={styles.stepText}>−</Text>
              </Pressable>
              <Text style={styles.time} accessibilityLabel={`${word} time ${clockLabel(time)}`}>{clockLabel(time)}</Text>
              <Pressable
                style={[styles.stepBtn, (!later || off) && styles.stepOff]}
                disabled={!later || off}
                onPress={() => step(slot, STEP)}
                accessibilityRole="button"
                accessibilityLabel={`${word} ${STEP} minutes later`}>
                <Text style={styles.stepText}>+</Text>
              </Pressable>
            </View>
          );
        })}
        {DOSE_SLOTS.some((s) => p.times[s] !== p.defaults[s]) ? (
          <Pressable
            disabled={saving !== null}
            onPress={() => void save('reset', { times: p.defaults })}
            accessibilityRole="button"
            accessibilityLabel="Reset dose times">
            <Text style={styles.link}>Reset to {DOSE_SLOTS.map((s) => clockLabel(p.defaults[s])).join(', ')}</Text>
          </Pressable>
        ) : null}
        <Text style={styles.small}>Times are India time. Nothing is sent between 11 pm and 5 am.</Text>
      </View>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}

const styles = StyleSheet.create({
  pad: { padding: Space[4], gap: Space[3] },
  card: { gap: Space[3], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  dim: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space[3] },
  rowText: { flex: 1, gap: 2 },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  small: { ...Type.small, color: Colors.inkMuted },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: Space[2] },
  slot: { ...Type.body, color: Colors.ink },
  time: { ...Type.bodyStrong, color: Colors.ink, minWidth: 76, textAlign: 'center' },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  stepOff: { opacity: 0.4 },
  stepText: { ...Type.bodyStrong, color: Colors.primary, fontSize: 20 },
  link: { ...Type.small, color: Colors.primary, fontFamily: Fonts.bold, paddingVertical: Space[2] },
});

// Dark launch: off for this person, the screen is not mounted and a link lands on Not available.
export default gated(['consult', 'push_campaigns'], NotificationsScreen);
