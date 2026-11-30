import { useQuery } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { PhoneIncoming, Zap } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';

import { Colors, Radius, Type } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { DOCTOR_ME_KEY, fetchDoctorMe } from '@/hooks/use-doctor-me';
import { doctor as doctorApi, friendlyError } from '@/lib/consult/api';
import { formatCountdown } from '@/lib/consult/bookingFlow';
import { formatPaise } from '@/lib/consult/format';
import { DOCTOR_CHECK_IN_MS, offlineReasonText, onlineFor, patientLine, ringShareLeft, secondsLeft } from '@/lib/consult/instant';
import { serverNow } from '@/lib/consult/time';
import type { DoctorInstantState } from '@/lib/consult/types';

/** Buzz, pause, buzz, rest: repeated by the OS until the ring is answered or runs out. */
export const RING_VIBRATION = [0, 700, 300, 700, 1300];

interface Desk {
  state: DoctorInstantState;
  now: number;
  busy: boolean;
  error: string | null;
  toggle: () => void;
  /** Read the state again now (pull to refresh on the doctor home). */
  refresh: () => void;
}

/** After a failed first read, try again this often until one works. */
export const DESK_RETRY_MS = 10_000;

const DeskContext = createContext<Desk | null>(null);

/** The desk, or null for anyone who does not take instant consults (and before the first read). */
export const useInstantDesk = () => useContext(DeskContext);

/**
 * Instant consults for an approved General Physician (P10), app-wide like the web's doctor pages:
 * the check-in every few seconds while online (keeps the doctor online, and is how a ring arrives),
 * the ring sheet over any screen with vibration and a 60 s bar, and opening the consultation once
 * the patient has paid. Timers stop in the background, so the server sets the doctor offline after
 * a while there; a ring push ("Patient waiting for a Doc") brings them back to the doctor home.
 */
export function InstantDeskProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  // Shares the tabs layout's query (same key), so no extra request for patients.
  const me = useQuery({ queryKey: DOCTOR_ME_KEY, queryFn: fetchDoctorMe, enabled: !!userId, staleTime: 30_000, retry: 1 });
  const approved = !!userId && me.data?.status === 'APPROVED';
  const appActive = useAppActive();
  const pathname = usePathname();

  // Tagged with the account it was read for, so another account never sees it. The provider wraps
  // the whole navigator, so it is never remounted (a key would reset navigation on sign-in).
  const [held, setHeld] = useState<{ userId: string; state: DoctorInstantState } | null>(null);
  const state = approved && held && held.userId === userId ? held.state : null;
  const setState = useCallback((s: DoctorInstantState) => { if (userId) setHeld({ userId, state: s }); }, [userId]);
  const [readAttempt, setReadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => serverNow());
  const opened = useRef<string | null>(null);

  // Read once, again on every return to the front (the server may have set them offline), and
  // again every few seconds after a failure, so one bad network moment can't hide the switch.
  useEffect(() => {
    if (!approved || !appActive) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    doctorApi.instantState()
      .then((s) => { if (alive) setState(s); })
      .catch(() => { if (alive) retry = setTimeout(() => setReadAttempt((n) => n + 1), DESK_RETRY_MS); });
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [approved, appActive, readAttempt, setState]);

  const online = !!state?.online;
  const waiting = !!state?.accepted || !!state?.toJoin;
  // Online: check in. Offline but a patient is paying: just watch.
  useEffect(() => {
    if (!approved || !appActive || (!online && !waiting)) return;
    let alive = true;
    const t = setInterval(() => {
      const call = online ? doctorApi.checkIn() : doctorApi.instantState();
      call.then((s) => { if (alive) { setState(s); setError(null); } }).catch(() => { /* the next check-in tries again */ });
    }, DOCTOR_CHECK_IN_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [approved, appActive, online, waiting, setState]);

  // Keyed on ids: every check-in brings new objects, and the buzz must not restart each time.
  const ringId = state?.ring?.id ?? null;
  const acceptedId = state?.accepted?.id ?? null;
  useEffect(() => {
    if (!ringId && !acceptedId) return;
    const tick = () => setNow(serverNow());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [ringId, acceptedId]);

  // A ring ends on its own at 0:00 even when no check-in says so (background, no network), and the
  // buzz stops while the app is in the background.
  const ringExpired = !!state?.ring && secondsLeft(state.ring.ringExpiresAt, now) === 0;
  const ringing = !!ringId && !ringExpired && appActive;
  useEffect(() => {
    if (!ringing) return;
    Vibration.vibrate(RING_VIBRATION, true);
    return () => Vibration.cancel();
  }, [ringing, ringId]);

  // Paid: open the consultation once, where the doctor joins as for any booking.
  const toJoin = state?.toJoin?.consultationId ?? null;
  useEffect(() => {
    if (!toJoin || opened.current === toJoin) return;
    opened.current = toJoin;
    if (pathname !== `/doctor/consultations/${toJoin}`) {
      router.push({ pathname: '/doctor/consultations/[id]', params: { id: toJoin } });
    }
  }, [toJoin, pathname]);

  const act = useCallback(async (fn: () => Promise<DoctorInstantState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await fn());
    } catch (e) {
      setError(friendlyError(e));
      doctorApi.instantState().then(setState).catch(() => {});
    } finally {
      setBusy(false);
    }
  }, [setState]);

  const value = useMemo<Desk | null>(
    () => (state?.eligible ? {
      state,
      now,
      busy,
      error,
      toggle: () => void act(() => doctorApi.setOnline(!state.online)),
      refresh: () => setReadAttempt((n) => n + 1),
    } : null),
    [state, now, busy, error, act],
  );

  const ring = value && !ringExpired ? state?.ring ?? null : null;
  return (
    <DeskContext.Provider value={value}>
      {children}
      <Modal visible={!!ring} transparent animationType="slide" onRequestClose={() => { /* answer it: Accept or Decline */ }}>
        {ring ? (
          <View style={styles.backdrop}>
            <View style={styles.sheet} accessibilityViewIsModal accessibilityRole="alert" testID="instant-ring">
              <View style={styles.ringTop}>
                <View style={styles.titleRow}>
                  <PhoneIncoming size={20} color={Colors.success} />
                  <Text style={styles.ringTitle} accessibilityRole="header">Instant consult request</Text>
                </View>
                <Text style={styles.ringTimer} accessibilityLabel={`${secondsLeft(ring.ringExpiresAt, now, 60)} seconds left to answer`}>
                  {formatCountdown(secondsLeft(ring.ringExpiresAt, now, 60))}
                </Text>
              </View>
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${ringShareLeft(ring.ringExpiresAt, now) * 100}%` }]} />
              </View>
              <Detail label="Patient" value={patientLine(ring.patientAge, ring.patientGender)} strong />
              <Detail label="Reason" value={ring.reason} />
              <Detail
                label="Allergies"
                value={ring.allergies.length > 0 ? ring.allergies.join(', ') : ring.allergiesConfirmed ? 'None known' : 'Not asked yet'}
                danger={ring.allergies.length > 0}
              />
              {ring.feePaise !== null ? <Detail label="Fee" value={`${formatPaise(ring.feePaise)} (your fee)`} /> : null}
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              <View style={styles.actions}>
                <Pressable
                  style={[styles.accept, busy && styles.off]}
                  disabled={busy}
                  onPress={() => void act(() => doctorApi.acceptInstant(ring.id))}
                  accessibilityRole="button"
                  accessibilityLabel="Accept"
                  accessibilityState={{ disabled: busy, busy }}>
                  {busy ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.acceptText}>Accept</Text>}
                </Pressable>
                <Pressable
                  style={[styles.decline, busy && styles.off]}
                  disabled={busy}
                  onPress={() => void act(() => doctorApi.declineInstant(ring.id))}
                  accessibilityRole="button"
                  accessibilityLabel="Decline"
                  accessibilityState={{ disabled: busy }}>
                  <Text style={styles.declineText}>Decline</Text>
                </Pressable>
              </View>
              <Text style={styles.small}>The patient&apos;s name shows after you accept. They pay first, then you join.</Text>
            </View>
          </View>
        ) : null}
      </Modal>
    </DeskContext.Provider>
  );
}

function Detail({ label, value, strong, danger }: { label: string; value: string; strong?: boolean; danger?: boolean }) {
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, strong && styles.strong, danger && styles.danger]}>{value}</Text>
    </View>
  );
}

/** The doctor home's online switch, with "waiting for the patient to pay" and "join now". */
export function InstantSwitch() {
  const desk = useContext(DeskContext);
  if (!desk) return null;
  const { state, now, busy, error, toggle } = desk;
  const online = state.online;
  const reason = offlineReasonText(state.offlineReason);
  const label = !online ? 'Offline' : state.inConsult ? 'In a consult' : state.bookedSoon ? 'Online · booked patient due soon' : `Online · ${onlineFor(state.onlineSince, now)}`;
  const amber = online && (state.inConsult || !!state.bookedSoon);

  return (
    <View style={styles.wrap} testID="instant-switch">
      <View style={styles.card}>
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <Zap size={16} color={Colors.primary} />
            <Text style={styles.cardTitle}>Instant consults</Text>
          </View>
          <Text style={styles.small}>
            {online ? 'Keep the app open with sound on. You go offline when you close it.' : 'Switch on to be rung when a patient wants a Doc now.'}
          </Text>
        </View>
        <Pressable
          style={[styles.switch, online && (amber ? styles.switchAmber : styles.switchOn), busy && styles.off]}
          onPress={toggle}
          disabled={busy}
          accessibilityRole="switch"
          accessibilityLabel="Instant consults"
          accessibilityValue={{ text: label }}
          accessibilityState={{ checked: online, disabled: busy }}
          aria-checked={online}>
          <View style={[styles.track, online && (amber ? styles.trackAmber : styles.trackOn)]}>
            <View style={[styles.knob, online && styles.knobOn]} />
          </View>
          <Text style={[styles.switchText, online && (amber ? styles.amberText : styles.onText)]}>{label}</Text>
        </Pressable>
      </View>
      {reason && !online ? <Text style={styles.reason} accessibilityRole="text">{reason}</Text> : null}
      {error && !state.ring ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

      {state.accepted && !state.accepted.paid ? (
        <View style={styles.waitPay} accessibilityLiveRegion="polite">
          <Text style={styles.waitTitle}>
            Waiting for {state.accepted.patientName} to pay · {formatCountdown(secondsLeft(state.accepted.payBy, now))}
          </Text>
          <Text style={styles.waitBody}>{patientLine(state.accepted.patientAge, state.accepted.patientGender)} · {state.accepted.reason}</Text>
          <Text style={styles.waitBody}>The consultation opens here once they pay. If they don&apos;t, you&apos;re back online for others.</Text>
        </View>
      ) : null}
      {state.toJoin ? (
        <View style={styles.paid} accessibilityLiveRegion="polite">
          <Text style={styles.paidText}><Text style={styles.strong}>{state.toJoin.patientName} has paid.</Text> {state.toJoin.reason}</Text>
          <Pressable
            style={styles.joinBtn}
            onPress={() => router.push({ pathname: '/doctor/consultations/[id]', params: { id: state.toJoin!.consultationId } })}
            accessibilityRole="button"
            accessibilityLabel="Join now">
            <Text style={styles.acceptText}>Join now</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  wrap: { gap: 8 },
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: 14, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { ...Type.bodyStrong, color: Colors.ink },
  small: { ...Type.caption, color: Colors.inkMuted },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingLeft: 6, paddingRight: 14, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border },
  switchOn: { borderColor: Colors.success, backgroundColor: Colors.successSoft },
  switchAmber: { borderColor: Colors.warning, backgroundColor: Colors.warningSoft },
  track: { width: 40, height: 24, borderRadius: 12, backgroundColor: '#d1d5db', justifyContent: 'center' },
  trackOn: { backgroundColor: Colors.success },
  trackAmber: { backgroundColor: Colors.warning },
  knob: { width: 16, height: 16, marginLeft: 4, borderRadius: 8, backgroundColor: '#fff' },
  knobOn: { marginLeft: 20 },
  switchText: { ...Type.small, fontWeight: '600', color: Colors.inkMuted },
  onText: { color: Colors.successInk },
  amberText: { color: Colors.warningInk },
  reason: { ...Type.small, padding: 12, borderRadius: Radius.md, backgroundColor: Colors.warningSoft, color: Colors.warningInk },
  error: { ...Type.small, fontWeight: '600', padding: 12, borderRadius: Radius.md, backgroundColor: Colors.dangerSoft, color: Colors.dangerInk },
  waitPay: { gap: 4, padding: 14, borderRadius: Radius.lg, borderWidth: 1, borderColor: '#fcd34d', backgroundColor: Colors.warningSoft },
  waitTitle: { ...Type.bodyStrong, color: Colors.warningInk },
  waitBody: { ...Type.small, color: Colors.warningInk },
  paid: { gap: 10, padding: 14, borderRadius: Radius.lg, borderWidth: 1, borderColor: '#86efac', backgroundColor: Colors.successSoft },
  paidText: { ...Type.small, color: Colors.successInk },
  joinBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: Radius.md, backgroundColor: Colors.success },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { gap: 10, padding: 20, paddingBottom: 32, borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl, backgroundColor: Colors.surface },
  ringTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  ringTitle: { ...Type.titleSm, color: Colors.ink },
  ringTimer: { ...Type.titleSm, color: Colors.successInk, fontVariant: ['tabular-nums'] },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: '#e5e7eb' },
  barFill: { height: '100%', backgroundColor: Colors.success },
  detail: { flexDirection: 'row', gap: 12 },
  detailLabel: { ...Type.small, width: 80, color: Colors.inkMuted },
  detailValue: { ...Type.small, flex: 1, color: Colors.ink },
  strong: { fontWeight: '700' },
  danger: { fontWeight: '700', color: Colors.danger },
  actions: { flexDirection: 'row', gap: 12, marginTop: 6 },
  accept: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: Radius.md, backgroundColor: Colors.success },
  acceptText: { ...Type.bodyStrong, color: Colors.onPrimary },
  decline: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.borderStrong },
  declineText: { ...Type.bodyStrong, color: Colors.ink },
  off: { opacity: 0.5 },
});
