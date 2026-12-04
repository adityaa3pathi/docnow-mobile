import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { NotificationPrompt } from '@/components/notifications/notification-prompt';
import { Colors, Radius, Space, Type, Fonts } from '@/constants/theme';
import { consult, errorStatus, friendlyError } from '@/lib/consult/api';
import { UNSCHEDULED, courseLine, remindersStatus, slotsLine, type MedicineReminders } from '@/lib/consult/medicineReminders';

export const medicineRemindersKey = (bookingId: string) => ['consult', 'medicine-reminders', bookingId] as const;

interface Props {
  bookingId: string;
  /** Where the card sits, so the reminder push can scroll to it. */
  onLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * P12 S2: medicine reminders for this prescription. The person turns them on or off and sees each
 * medicine's dose times and course. Dose times are changed in Profile › Notifications.
 */
export function MedicineRemindersCard({ bookingId, onLayout }: Props) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: medicineRemindersKey(bookingId),
    queryFn: () => consult.medicineReminders(bookingId),
    // No prescription (404) is an answer, not a failure to retry.
    retry: (count, e) => errorStatus(e) !== 404 && count < 2,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const state = query.data;
  // A failed background refresh keeps the card it already has.
  if (!state && query.isError) {
    if (errorStatus(query.error) === 404) return null;
    return <Notice tone="error">{friendlyError(query.error, 'Could not load medicine reminders.')}</Notice>;
  }
  if (!state || !state.medicines.length) return null;

  async function set(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      queryClient.setQueryData<MedicineReminders>(medicineRemindersKey(bookingId), await consult.setMedicineReminders(bookingId, enabled));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const canTurnOn = !!state.endsOn && !state.ended;
  return (
    <View style={styles.card} onLayout={onLayout} testID="medicine-reminders-card">
      <Text style={styles.title} accessibilityRole="header">
        Medicine reminders {!state.enabled ? 'off' : state.medicineRemindersOn ? 'on' : 'paused'}
      </Text>
      <Text style={styles.body} testID="medicine-reminders-status">{remindersStatus(state)}</Text>
      {state.medicines.map((m) => (
        <View key={m.index} style={styles.medicine}>
          <Text style={styles.name}>{m.title}{m.dose ? ` · ${m.dose}` : ''}</Text>
          {m.course ? (
            <>
              <Text style={styles.line}>{slotsLine(m.course.slots, state.times)}{m.food ? `, ${m.food.toLowerCase()}` : ''}</Text>
              <Text style={styles.body}>{courseLine(m.course)}</Text>
            </>
          ) : (
            <Text style={styles.body}>{UNSCHEDULED}</Text>
          )}
        </View>
      ))}
      {state.enabled ? (
        <ActionButton label="Turn off reminders" busyLabel="Turning off..." variant="soft" busy={busy} onPress={() => void set(false)} />
      ) : canTurnOn ? (
        <ActionButton label="Remind me" busyLabel="Turning on..." busy={busy} onPress={() => void set(true)} />
      ) : null}
      {state.enabled && state.medicineRemindersOn ? (
        // Shows itself only while the phone's notifications are off for DocNow.
        <NotificationPrompt title="Turn on notifications for reminders" body="Medicine reminders come as notifications. Turn them on so you get them." />
      ) : null}
      <Pressable onPress={() => router.push('/account/notifications')} accessibilityRole="link" accessibilityLabel="Change reminder times">
        <Text style={styles.link}>{state.enabled && !state.medicineRemindersOn ? 'Turn medicine reminders back on' : 'Change reminder times'}</Text>
      </Pressable>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Space[2], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  medicine: { gap: 2, padding: Space[3], borderRadius: Radius.md, backgroundColor: Colors.surfaceSubtle },
  name: { ...Type.bodyStrong, color: Colors.ink },
  line: { ...Type.small, color: Colors.ink },
  link: { ...Type.small, color: Colors.primary, fontFamily: Fonts.bold, paddingVertical: Space[2] },
});
