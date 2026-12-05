import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AddPersonSheet } from '@/components/consult/add-person-sheet';
import { DoctorAvatar } from '@/components/consult/doctor-card';
import { PersonPicker } from '@/components/consult/person-picker';
import { PromoBox } from '@/components/consult/promo-box';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { WalletToggle } from '@/components/consult/wallet-toggle';
import { Notice } from '@/components/doctor/ui';
import { HealthDetailsForm } from '@/components/health/health-details-form';
import { ShareRecordToggle } from '@/components/records/share-record-toggle';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Colors, Radius, Type } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { account } from '@/lib/account/api';
import { useAuth } from '@/lib/auth';
import { consult, errorStatus, errorText, friendlyError, instant, people as peopleApi, type Person } from '@/lib/consult/api';
import { formatCountdown, mapCreateError } from '@/lib/consult/bookingFlow';
import { formatPaise } from '@/lib/consult/format';
import {
  AVAILABILITY_REFRESH_MS, EMERGENCY_HINT_AFTER_MS, INSTANT_POLL_MS, REASON_MAX, cleanReason, docsOnline, elapsed, endedCopy, feeRange, instantScreen, instantVariant, queueLine, secondsLeft,
} from '@/lib/consult/instant';
import { sortPeople } from '@/lib/consult/people';
import { consultPrice, priceLines, walletRupeesToPaise } from '@/lib/consult/price';
import { forgetKey, keyFor, saveActiveBooking } from '@/lib/consult/store';
import { serverNow } from '@/lib/consult/time';
import type { ConsultPromoQuote, InstantAvailability, InstantView } from '@/lib/consult/types';
import { allergyState, isSelfPerson } from '@/lib/health';

/** Ticks once a second on the server clock, for the timers. */
function useTick(active: boolean) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(serverNow());
    // At once too: the clock may have stood still since the last screen or the background.
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [active]);
  return now;
}

function EmergencyLine() {
  return (
    <Pressable
      style={styles.emergency}
      onPress={() => void Linking.openURL('tel:112').catch(() => {})}
      accessibilityRole="button"
      accessibilityLabel="Chest pain, trouble breathing, fainting or heavy bleeding? Call 112 or go to the nearest hospital now. Double tap to call 112.">
      <Text style={styles.emergencyText}>
        Chest pain, trouble breathing, fainting or heavy bleeding? Call <Text style={styles.bold}>112</Text> or go to the nearest hospital now.
      </Text>
      <Text style={styles.emergencyCall}>Call 112</Text>
    </Pressable>
  );
}

function Button({ label, onPress, busy, disabled, tone = 'primary' }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; tone?: 'primary' | 'soft' | 'ghost' }) {
  const off = !!disabled || !!busy;
  return (
    <Pressable
      style={[styles.button, tone === 'soft' && styles.buttonSoft, tone === 'ghost' && styles.buttonGhost, off && styles.off]}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!busy }}>
      {busy ? <ActivityIndicator color={tone === 'primary' ? Colors.onPrimary : Colors.primary} /> : null}
      <Text style={[styles.buttonText, tone !== 'primary' && styles.buttonTextSoft]}>{label}</Text>
    </Pressable>
  );
}

/**
 * "Consult a Doc now" (P10): ask, wait while the server finds a free General Physician, pay once
 * one accepts, then the booking screen takes over. The server's request is the truth; this screen
 * polls it every few seconds while it is in front, and picks a live request up again on return.
 */
export default function ConsultNowScreen() {
  const { user, signOut } = useAuth();
  const userId = user?.id;
  const appActive = useAppActive();

  const [request, setRequest] = useState<InstantView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [availability, setAvailability] = useState<InstantAvailability | null>(null);

  // The form, kept after a request ends so "Try again" is one tap.
  const [people, setPeople] = useState<Person[] | null>(null);
  const [personId, setPersonId] = useState('');
  const [reason, setReason] = useState('');
  const [shareRecord, setShareRecord] = useState(false);
  const [skippedAllergies, setSkippedAllergies] = useState<string[]>([]);
  const [allergyDraft, setAllergyDraft] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Paying, once a Doc accepted.
  const [walletBalancePaise, setWalletBalancePaise] = useState<number | null>(null);
  const [useWallet, setUseWallet] = useState(false);
  const [promo, setPromo] = useState<ConsultPromoQuote | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  // A pay try whose outcome is unknown keeps its key; the wallet tick and code stay as they were.
  const [payLocked, setPayLocked] = useState(false);

  const screen = request ? instantScreen(request.status) : 'form';
  const live = screen === 'searching' || screen === 'pay';
  const now = useTick(live && appActive);

  const loadAvailability = useCallback(
    () => instant.availability().then(setAvailability).catch(() => setAvailability(null)),
    [],
  );

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    (async () => {
      try {
        // A thin profile can not make a Self person, and that is fine to skip.
        const listPeople = peopleApi.ensureSelf().catch(() => undefined).then(() => peopleApi.list());
        const [active, list, wallet] = await Promise.all([
          instant.active(),
          listPeople,
          account.wallet().catch(() => null),
          loadAvailability(),
        ]);
        if (!alive) return;
        const sorted = sortPeople(list);
        setPeople(sorted);
        setPersonId((cur) => cur || active.request?.patient.id || sorted[0]?.id || '');
        setWalletBalancePaise(wallet ? walletRupeesToPaise(wallet.balance) : null);
        if (active.request) setRequest(active.request);
      } catch (e) {
        if (alive) setLoadError(friendlyError(e));
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId, loadAvailability, attempt]);

  // Waiting and paying: ask for news every few seconds while the app is in front (the poll also
  // moves the queue along). Coming back from the background asks at once.
  const requestId = request?.id;
  useEffect(() => {
    if (!requestId || !live || !appActive) return;
    let alive = true;
    const poll = () => {
      instant.poll(requestId).then((v) => { if (alive) setRequest(v); }).catch(() => { /* the next poll tries again */ });
    };
    poll();
    const t = setInterval(poll, INSTANT_POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [requestId, live, appActive]);

  // Paid (the wallet, or from the web): straight to the booking. Replace, so back skips this screen.
  // It says "just booked" only when this screen saw the request turn BOOKED, not for one already
  // booked when the screen opened.
  const sawUnbooked = useRef(false);
  useEffect(() => {
    if (!request) return;
    if (request.status !== 'BOOKED') {
      sawUnbooked.current = true;
      return;
    }
    if (request.consultationId) {
      const id = request.consultationId;
      router.replace({ pathname: '/consult/booking/[id]', params: sawUnbooked.current ? { id, booked: '1' } : { id } });
    }
  }, [request]);

  // An ended request: refresh "who is online" for the next step.
  useEffect(() => {
    if (screen === 'ended') void loadAvailability();
  }, [screen, loadAvailability]);

  // On the form (and after an end), keep "who is online" fresh, so Find turns on when a Doc does.
  const idle = loaded && (screen === 'form' || screen === 'ended');
  useEffect(() => {
    if (!idle || !appActive) return;
    const t = setInterval(() => void loadAvailability(), AVAILABILITY_REFRESH_MS);
    return () => clearInterval(t);
  }, [idle, appActive, loadAvailability]);

  async function start() {
    if (!personId || busy) return;
    if (allergyDraft && !skippedAllergies.includes(personId)) {
      setProblem('Save the allergies you entered, or press Skip for now, first.');
      return;
    }
    const text = cleanReason(reason);
    if (text.length < 3) {
      setProblem('Tell the doctor briefly what is wrong.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      setRequest(await instant.start({ patientId: personId, reason: text, shareRecord }));
      setPromo(null);
      setUseWallet(false);
      setPayLocked(false);
    } catch (e) {
      if (errorStatus(e) === 401) {
        setProblem('Your session ended. Please log in again.');
        void signOut();
      } else setProblem(friendlyError(e));
      if (errorStatus(e) === 409) {
        void loadAvailability();
        // Already looking (another phone, the web): show that request instead of the form.
        instant.active().then((a) => { if (a.request) { setProblem(null); setRequest(a.request); } }).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!request || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      setRequest(await instant.cancel(request.id));
    } catch (e) {
      setProblem(friendlyError(e));
      // Too late to stop (paid meanwhile, say): read it again; a booked request opens the booking.
      if (errorStatus(e) === 409) instant.poll(request.id).then(setRequest).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    if (!request?.doctor || !request.slotId || !userId || busy || promoChecking) return;
    setBusy(true);
    setProblem(null);
    const shown = consultPrice(request.doctor.feePaise, walletBalancePaise ?? 0, useWallet, promo?.discountPaise);
    const withWallet = shown.walletPaise > 0;
    const variant = instantVariant(withWallet, promo?.code);
    const patientId = request.patient.id;
    const slotId = request.slotId;
    try {
      const key = await keyFor(slotId, patientId, variant);
      const res = await consult.createBooking({
        slotId,
        patientId,
        idempotencyKey: key,
        instantRequestId: request.id,
        ...(withWallet ? { useWallet: true, expectedWalletPaise: shown.walletPaise } : {}),
        ...(promo ? { promoCode: promo.code, expectedDiscountPaise: shown.discountPaise } : {}),
        shareRecord: request.shareRecord,
      });
      await saveActiveBooking({ id: res.consultationId, slotId, patientId, userId });
      router.replace({
        pathname: '/consult/booking/[id]',
        params: res.status === 'CONFIRMED' ? { id: res.consultationId, booked: '1' } : { id: res.consultationId, pay: '1' },
      });
    } catch (e) {
      const action = mapCreateError(errorStatus(e), errorText(e));
      if (action.forgetKey) await forgetKey(slotId, patientId, variant);
      setPayLocked(!action.forgetKey);
      if (action.kind === 'login') {
        setProblem('Your session ended. Please log in again.');
        void signOut();
      } else if (action.kind === 'wallet_changed') {
        const w = await account.wallet().catch(() => null);
        setWalletBalancePaise(w ? walletRupeesToPaise(w.balance) : null);
        setProblem('Your wallet balance just changed. Check the amount and try again.');
      } else if ((action.kind === 'promo_changed' || action.kind === 'promo_refused') && promo) {
        setPromo(null);
        setProblem(action.kind === 'promo_changed'
          ? `The discount for ${promo.code} just changed. Apply it again to see the new amount.`
          : `${friendlyError(e).replace(/\.$/, '')}. The code was removed; check the new amount.`);
      } else if (action.kind === 'busy') setProblem('The payment service is busy. Please try again in a moment.');
      else setProblem(friendlyError(e));
      instant.poll(request.id).then(setRequest).catch(() => {});
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <View style={styles.pad}>
        <ErrorState message={loadError} onRetry={() => { setLoadError(null); setLoaded(false); setAttempt((n) => n + 1); }} />
      </View>
    );
  }
  if (!loaded || !people) return <LoadingBlock label="Getting things ready" />;

  const chosen = people.find((p) => p.id === personId) ?? null;
  const fees = availability ? feeRange(availability) : null;
  const nobodyOnline = availability?.online === 0;

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {screen === 'form' ? (
        <>
          <Text style={styles.h1} accessibilityRole="header">Consult a Doc now</Text>
          <Text style={styles.sub}>
            {availability && availability.online > 0
              ? `${docsOnline(availability.online)}. You pay only after a Doc accepts${fees ? ` (fee ${fees})` : ''}.`
              : 'You pay only after a Doc accepts.'}
          </Text>
          {nobodyOnline ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoTitle}>No Doc is online right now</Text>
              {availability?.nextSlot ? (
                <Pressable
                  onPress={() => router.push({ pathname: '/consult/doctor/[id]', params: { id: availability.nextSlot!.doctorId } })}
                  accessibilityRole="link"
                  accessibilityLabel={`Book a time instead with ${availability.nextSlot.doctorName}`}>
                  <Text style={styles.body}>Book a time instead: <Text style={styles.link}>{availability.nextSlot.doctorName}</Text>.</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => router.push('/doctors')} accessibilityRole="link" accessibilityLabel="Book a time with any doctor">
                  <Text style={styles.body}>Book a time with <Text style={styles.link}>any doctor</Text>.</Text>
                </Pressable>
              )}
            </View>
          ) : null}

          <View style={styles.card}>
            <PersonPicker
              people={people}
              value={personId}
              onChange={(id) => {
                if (id !== personId) setShareRecord(false);
                setPersonId(id);
              }}
              onAdd={() => setAddOpen(true)}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.h2} nativeID="instant-reason-label">What&apos;s wrong?</Text>
            <Text style={styles.sub}>The doctor reads this before accepting.</Text>
            <TextInput
              testID="instant-reason"
              style={styles.input}
              value={reason}
              onChangeText={setReason}
              maxLength={REASON_MAX}
              multiline
              placeholder="For example: fever since yesterday, body ache"
              placeholderTextColor={Colors.inkSubtle}
              accessibilityLabel="What's wrong? The doctor reads this before accepting."
              aria-labelledby="instant-reason-label"
            />
            <Text style={styles.counter}>{reason.length}/{REASON_MAX}</Text>
          </View>

          {chosen && allergyState(chosen) === 'unknown' && !skippedAllergies.includes(chosen.id) ? (
            <View style={styles.card} testID="instant-allergies">
              <Text style={styles.h2} accessibilityRole="header">
                {isSelfPerson(chosen) ? 'Do you have any allergies?' : `Does ${chosen.name} have any allergies?`}
              </Text>
              <Text style={styles.sub}>The doctor checks this before prescribing.</Text>
              <HealthDetailsForm
                key={chosen.id}
                person={chosen}
                mode="allergies"
                saveLabel="Save allergies"
                onSkip={() => {
                  setAllergyDraft(false);
                  setSkippedAllergies((cur) => [...cur, chosen.id]);
                }}
                onDirtyChange={setAllergyDraft}
                onSaved={(saved) => {
                  setAllergyDraft(false);
                  setPeople((cur) => (cur ? cur.map((p) => (p.id === saved.id ? { ...p, ...saved } : p)) : cur));
                }}
              />
            </View>
          ) : null}

          {chosen ? (
            <ShareRecordToggle
              doctorName="the doctor who accepts"
              forName={isSelfPerson(chosen) ? undefined : chosen.name}
              checked={shareRecord}
              onChange={setShareRecord}
              disabled={busy}
            />
          ) : null}

          {problem ? <Notice tone="error">{problem}</Notice> : null}

          <Button label={busy ? 'Finding a Doc' : 'Find a Doc now'} busy={busy} disabled={!personId || nobodyOnline} onPress={start} />
          <Text style={styles.note}>Nothing is charged until a Doc accepts.</Text>
        </>
      ) : null}

      {screen === 'searching' && request ? (
        <View style={styles.centre}>
          <Text style={styles.h1} accessibilityRole="header">Finding a Doc for you</Text>
          <View style={styles.timerRing} accessibilityRole="timer" accessibilityLabel={`Searching for ${elapsed(request.createdAt, now)}`}>
            <Text style={styles.timer}>{elapsed(request.createdAt, now)}</Text>
          </View>
          <View style={styles.steps} accessibilityLabel="Steps">
            <Text style={styles.stepDone}>✓  Request sent to available Docs</Text>
            <View style={styles.stepRow}>
              <PulseDot color={Colors.primary} />
              <Text style={styles.stepNow}>Waiting for a Doc to accept</Text>
            </View>
            <Text style={styles.stepLater}>○  Pay and join the call</Text>
          </View>
          <View style={styles.queue} accessibilityLiveRegion="polite">
            <Text style={styles.body}>{queueLine(request)}</Text>
          </View>
          <Text style={styles.sub}>For {request.patient.name} · You can leave this screen; we&apos;ll notify your phone when a Doc accepts.</Text>
          {now - Date.parse(request.createdAt) >= EMERGENCY_HINT_AFTER_MS ? <EmergencyLine /> : null}
          {problem ? <Notice tone="error">{problem}</Notice> : null}
          <Button label="Stop looking" tone="soft" busy={busy} onPress={stop} />
          <Text style={styles.note}>Nothing has been charged.</Text>
        </View>
      ) : null}

      {screen === 'pay' && request?.doctor && request.slotId ? (() => {
        const d = request.doctor;
        const price = consultPrice(d.feePaise, walletBalancePaise ?? 0, useWallet, promo?.discountPaise);
        const lines = priceLines(price, formatPaise, promo?.code);
        const left = secondsLeft(request.payBy, now, 180);
        const walletUsable = consultPrice(price.feePaise, walletBalancePaise ?? 0, true, promo?.discountPaise).walletPaise > 0;
        const payLabel = price.payPaise > 0 ? `Pay ${formatPaise(price.payPaise)} and join` : 'Confirm and join';
        return (
          <>
            <Notice tone="success">A Doc accepted. Pay to start the video call straight away.</Notice>
            <View style={[styles.card, styles.row]}>
              <DoctorAvatar doctor={d} size={64} />
              <View style={styles.flex1}>
                <Text style={styles.h2}>{d.displayName}</Text>
                <Text style={styles.sub}>{d.qualification} · {d.specialty}{d.experienceYears > 0 ? ` · ${d.experienceYears} yrs` : ''}</Text>
                {d.languages.length > 0 ? <Text style={styles.sub}>Speaks {d.languages.join(', ')}</Text> : null}
              </View>
            </View>
            <View style={styles.card}>
              {(lines ?? []).map((l) => (
                <View key={l.label} style={styles.priceRow}>
                  <Text style={styles.sub}>{l.label}</Text>
                  <Text style={styles.body}>{l.value}</Text>
                </View>
              ))}
              <View style={[styles.priceRow, lines ? styles.priceTotal : null]}>
                <Text style={styles.bodyStrong}>{price.discountPaise > 0 || price.walletPaise > 0 ? 'To pay now' : 'Consultation fee'}</Text>
                <Text style={styles.amount}>{formatPaise(price.payPaise)}</Text>
              </View>
            </View>
            <PromoBox
              doctorId={d.id}
              slotId={request.slotId}
              applied={promo}
              onChange={setPromo}
              disabled={busy || payLocked}
              onCheckingChange={setPromoChecking}
            />
            {walletUsable ? (
              <WalletToggle balancePaise={walletBalancePaise ?? 0} checked={useWallet} onChange={setUseWallet} price={price} disabled={busy || payLocked} />
            ) : null}
            {payLocked ? <Text style={styles.sub}>Your last try may still be going through, so try again with the same choice.</Text> : null}
            <View style={styles.warnBox} accessibilityLiveRegion="polite">
              <Text style={styles.body}>
                {d.displayName} is waiting. Pay within <Text style={styles.bold}>{formatCountdown(left)}</Text>.
              </Text>
            </View>
            {problem ? <Notice tone="error">{problem}</Notice> : null}
            <Button label={payLabel} busy={busy} disabled={left === 0 || promoChecking} onPress={pay} />
            <Text style={styles.note}>Secured by Razorpay · Full refund if the doctor does not join</Text>
            <Button label="Not now" tone="ghost" disabled={busy} onPress={stop} />
            <Text style={styles.note}>The doctor is freed. Nothing is charged.</Text>
          </>
        );
      })() : null}

      {screen === 'booked' ? <LoadingBlock label="Opening your consultation" /> : null}

      {screen === 'ended' && request ? (() => {
        const copy = endedCopy(request.status);
        return (
          <>
            <Text style={styles.h1} accessibilityRole="header">{copy.title}</Text>
            <Text style={styles.sub}>{copy.body}</Text>
            {availability?.nextSlot ? (
              <View style={styles.card}>
                <Text style={styles.sub}>Earliest Doc time</Text>
                <Text style={styles.bodyStrong}>{availability.nextSlot.doctorName} · {formatPaise(availability.nextSlot.feePaise)}</Text>
                <Button
                  label="See times"
                  onPress={() => router.push({ pathname: '/consult/doctor/[id]', params: { id: availability.nextSlot!.doctorId } })}
                />
              </View>
            ) : null}
            <Button
              label="Try again"
              disabled={nobodyOnline}
              onPress={() => {
                setRequest(null);
                setProblem(null);
              }}
            />
            {nobodyOnline ? <Text style={styles.note}>No Doc is online right now, so Try again is off.</Text> : null}
            <Button label="Book a time instead" tone="soft" onPress={() => router.push('/doctors')} />
            {request.status === 'NO_MATCH' ? <EmergencyLine /> : null}
          </>
        );
      })() : null}

      <AddPersonSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(p) => {
          setPeople((cur) => sortPeople([...(cur ?? []), p]));
          setShareRecord(false);
          setPersonId(p.id);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  flex1: { flex: 1, gap: 2 },
  pad: { padding: 16 },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  centre: { alignItems: 'center', gap: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  h1: { ...Type.titleLg, color: Colors.ink },
  h2: { ...Type.titleSm, color: Colors.ink },
  sub: { ...Type.small, color: Colors.inkMuted },
  body: { ...Type.body, color: Colors.ink },
  bodyStrong: { ...Type.bodyStrong, color: Colors.ink },
  bold: { fontWeight: '700' },
  link: { color: Colors.primary, fontWeight: '700', textDecorationLine: 'underline' },
  amount: { ...Type.titleSm, color: Colors.ink },
  card: { gap: 8, padding: 16, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  infoBox: { gap: 4, padding: 12, borderRadius: Radius.md, backgroundColor: Colors.infoSoft },
  infoTitle: { ...Type.bodyStrong, color: Colors.infoInk },
  warnBox: { padding: 12, borderRadius: Radius.md, backgroundColor: Colors.warningSoft },
  input: { ...Type.body, minHeight: 88, padding: 12, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.borderStrong, color: Colors.ink, textAlignVertical: 'top' },
  counter: { ...Type.caption, color: Colors.inkSubtle, textAlign: 'right' },
  button: { flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16, borderRadius: Radius.md, backgroundColor: Colors.primary },
  buttonSoft: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.borderStrong },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonText: { ...Type.bodyStrong, color: Colors.onPrimary },
  buttonTextSoft: { color: Colors.primary },
  off: { opacity: 0.5 },
  note: { ...Type.caption, color: Colors.inkMuted, textAlign: 'center' },
  timerRing: { width: 144, height: 144, borderRadius: 72, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primarySoft, borderWidth: 2, borderColor: Colors.primary },
  timer: { fontSize: 32, fontWeight: '700', color: Colors.primary, fontVariant: ['tabular-nums'] },
  steps: { alignSelf: 'stretch', gap: 8 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepDone: { ...Type.small, color: Colors.success },
  stepNow: { ...Type.small, fontWeight: '700', color: Colors.ink },
  stepLater: { ...Type.small, color: Colors.inkMuted },
  queue: { alignSelf: 'stretch', padding: 12, borderRadius: Radius.lg, backgroundColor: Colors.primarySoft },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  priceTotal: { borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: 8 },
  emergency: { alignSelf: 'stretch', gap: 6, padding: 12, borderRadius: Radius.md, backgroundColor: Colors.dangerSoft },
  emergencyText: { ...Type.small, color: Colors.dangerInk },
  emergencyCall: { ...Type.bodyStrong, color: Colors.danger, textDecorationLine: 'underline' },
});
