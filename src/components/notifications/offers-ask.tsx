import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { CAMPAIGN_CONSENT_KEY, campaignConsent, markOffersAsked, offersAskDue, type CampaignConsent } from '@/lib/campaign-consent';
import { getPermissionState, registerPushToken, requestPermission } from '@/lib/notifications';

type Phase = 'hidden' | 'asking' | 'saving' | 'done' | 'done-blocked';

/**
 * P14: the one in-context offers question, shown after an order went through (never on first
 * launch). Asked once per account on this phone; "No thanks" is as easy as "Yes". Saying yes also
 * asks for the phone's permission if it was never asked, since that is when it helps.
 */
export function OffersAsk({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<Phase>('hidden');
  const [failed, setFailed] = useState(false);
  // Staff and doctors never get offers (the server leaves them out), so they aren't asked.
  const userId = user && user.role === 'USER' ? user.id : null;

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void (async () => {
      if (!(await offersAskDue(userId))) return;
      // Not worth asking on a phone that can't get pushes, or someone who already said yes.
      if ((await getPermissionState()) === 'unsupported') return;
      const consent = await campaignConsent.get().catch(() => null);
      if (!alive || !consent) return;
      if (consent.offers) {
        await markOffersAsked(userId);
        return;
      }
      setPhase('asking');
    })();
    return () => {
      alive = false;
    };
  }, [userId]);

  if (!userId || phase === 'hidden') return null;

  async function answer(yes: boolean) {
    if (!userId) return;
    if (!yes) {
      await markOffersAsked(userId);
      setPhase('hidden');
      return;
    }
    setPhase('saving');
    setFailed(false);
    try {
      queryClient.setQueryData<CampaignConsent>(CAMPAIGN_CONSENT_KEY, await campaignConsent.save({ offers: true }, 'after-order'));
    } catch {
      setFailed(true);
      setPhase('asking');
      return;
    }
    // Saved: whatever happens below, the answer stands and the card says so.
    await markOffersAsked(userId);
    let permission = await getPermissionState().catch(() => 'unsupported' as const);
    if (permission === 'undetermined') {
      permission = await requestPermission().catch(() => 'unsupported' as const);
      if (permission === 'granted') void registerPushToken(userId);
    }
    setPhase(permission === 'denied' ? 'done-blocked' : 'done');
  }

  if (phase === 'done' || phase === 'done-blocked') {
    const blocked = phase === 'done-blocked';
    return (
      <View style={[styles.card, style]} accessibilityLiveRegion="polite" testID="offers-ask">
        <Text style={styles.title}>{"Done. We'll send the occasional offer."}</Text>
        <Text style={styles.body}>
          {blocked
            ? "Notifications are off for DocNow in your phone's settings, so turn them on there to get offers."
            : 'You can turn this off any time in Profile › Notifications.'}
        </Text>
        {blocked ? (
          <Pressable onPress={() => void Linking.openSettings()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Open settings to turn on notifications">
            <Text style={styles.link}>Open settings</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const busy = phase === 'saving';
  return (
    <View style={[styles.card, style]} testID="offers-ask">
      <Text style={styles.title}>Want to hear about offers?</Text>
      <Text style={styles.body}>Discounts and health packages, at most one a day and never at night. You can turn this off any time.</Text>
      {failed ? <Text style={styles.error}>We could not save that. Please try again.</Text> : null}
      <View style={styles.actions}>
        <Pressable
          style={[styles.primary, busy && styles.busy]}
          disabled={busy}
          onPress={() => void answer(true)}
          accessibilityRole="button"
          accessibilityLabel="Yes, send me offers">
          <Text style={styles.primaryText}>Yes, send offers</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => void answer(false)} hitSlop={8} accessibilityRole="button" accessibilityLabel="No thanks">
          <Text style={styles.secondaryText}>No thanks</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 4, padding: 14, borderRadius: Radius.xl, backgroundColor: Colors.primaryTint, borderWidth: 1, borderColor: Colors.primarySubtle },
  title: { fontSize: 14, fontFamily: Fonts.bold, color: Colors.primary },
  body: { fontFamily: Fonts.regular, fontSize: 13, color: Colors.foreground, lineHeight: 18 },
  error: { fontFamily: Fonts.regular, fontSize: 13, color: Colors.destructive },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 8 },
  primary: { backgroundColor: Colors.primary, borderRadius: Radius.md, paddingHorizontal: 16, paddingVertical: 9 },
  busy: { opacity: 0.6 },
  primaryText: { color: Colors.primaryForeground, fontFamily: Fonts.bold, fontSize: 13 },
  link: { fontSize: 13, color: Colors.primary, fontFamily: Fonts.bold, marginTop: 4 },
  secondaryText: { color: Colors.mutedForeground, fontFamily: Fonts.semibold, fontSize: 13 },
});
