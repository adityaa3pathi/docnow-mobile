import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Switch, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Notice } from '@/components/doctor/ui';
import { Colors, Radius, Space, Type, Fonts } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { CAMPAIGN_CONSENT_KEY, campaignConsent, type CampaignConsent } from '@/lib/campaign-consent';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getPermissionState, type PermissionState } from '@/lib/notifications';

type Topic = 'offers' | 'updates';

/**
 * Profile › Notifications (P14): the offers opt-in (off until the person turns it on) and the
 * service-updates switch, plus a row that opens the phone's settings when DocNow's notifications
 * are off there, since no switch here can turn them back on.
 */
export function CampaignSettings() {
  const queryClient = useQueryClient();
  const consent = useQuery({ queryKey: CAMPAIGN_CONSENT_KEY, queryFn: campaignConsent.get });
  const [saving, setSaving] = useState<Topic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const permission = usePermission();
  // Staff and doctors never get offers (the server leaves them out); doctors still get updates.
  const { user } = useAuth();
  const offersFor = user?.role === 'USER';

  async function save(topic: Topic, on: boolean) {
    setSaving(topic);
    setError(null);
    try {
      queryClient.setQueryData<CampaignConsent>(CAMPAIGN_CONSENT_KEY, await campaignConsent.save({ [topic]: on }, 'profile'));
    } catch (e) {
      setError(errorMessage(e, 'We could not save that. Please try again.'));
    } finally {
      setSaving(null);
    }
  }

  const c = consent.data;
  return (
    <View style={styles.card} testID="campaign-settings">
      {permission === 'denied' ? (
        <Pressable
          style={styles.osRow}
          onPress={() => void Linking.openSettings()}
          accessibilityRole="button"
          accessibilityLabel="Notifications are off for DocNow in your phone's settings. Open settings">
          <Text style={styles.osText}>{"Notifications are off for DocNow in your phone's settings, so nothing below can reach you."}</Text>
          <Text style={styles.link}>Open settings</Text>
        </Pressable>
      ) : null}

      {!c ? (
        consent.isLoading ? (
          <Text style={styles.body}>Loading…</Text>
        ) : (
          <Pressable onPress={() => void consent.refetch()} accessibilityRole="button" accessibilityLabel="Try loading offer settings again">
            <Text style={styles.body}>We could not load these settings. <Text style={styles.link}>Try again</Text></Text>
          </Pressable>
        )
      ) : (
        <>
          {offersFor ? (
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.title}>Offers and health packages</Text>
              <Text style={styles.body}>{"Now and then, a discount or a package we think you'd like. At most one a day, never at night. Off unless you turn it on."}</Text>
            </View>
            <Switch
              value={c.offers}
              disabled={saving !== null}
              onValueChange={(on) => void save('offers', on)}
              accessibilityLabel="Offers and health packages"
              aria-checked={c.offers}
              trackColor={{ true: Colors.primary }}
              testID="offers-switch"
            />
          </View>
          ) : null}
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.title}>DocNow updates</Text>
              <Text style={styles.body}>Service news, like holiday lab timings or a problem with the app. No offers.</Text>
            </View>
            <Switch
              value={c.updates}
              disabled={saving !== null}
              onValueChange={(on) => void save('updates', on)}
              accessibilityLabel="DocNow updates"
              aria-checked={c.updates}
              trackColor={{ true: Colors.primary }}
              testID="updates-switch"
            />
          </View>
          <Text style={styles.small}>{"Consultation, prescription, report and reminder alerts don't depend on these switches."}</Text>
        </>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </View>
  );
}

/** The phone's own permission for DocNow, read again after a trip to Settings. */
function usePermission(): PermissionState | null {
  const [state, setState] = useState<PermissionState | null>(null);
  const [tick, setTick] = useState(0);
  useAppActive(() => setTick((t) => t + 1));
  useEffect(() => {
    let alive = true;
    void getPermissionState().then((s) => {
      if (alive) setState(s);
    });
    return () => {
      alive = false;
    };
  }, [tick]);
  return state;
}

const styles = StyleSheet.create({
  card: { gap: Space[3], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space[3] },
  rowText: { flex: 1, gap: 2 },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  small: { ...Type.small, color: Colors.inkMuted },
  osRow: { gap: Space[1], padding: Space[3], borderRadius: Radius.md, backgroundColor: Colors.warningSoft },
  osText: { ...Type.small, color: Colors.warningInk },
  link: { ...Type.small, color: Colors.primary, fontFamily: Fonts.bold },
});
