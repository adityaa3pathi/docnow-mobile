import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AddPersonSheet } from '@/components/consult/add-person-sheet';
import { BookingSummary } from '@/components/consult/booking-summary';
import { FamilyIntakeSheet } from '@/components/consult/family-intake-sheet';
import { PersonPicker } from '@/components/consult/person-picker';
import { PromoBox } from '@/components/consult/promo-box';
import { WalletToggle } from '@/components/consult/wallet-toggle';
import { HealthDetailsForm } from '@/components/health/health-details-form';
import { ShareRecordToggle } from '@/components/records/share-record-toggle';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { Colors, Radius } from '@/constants/theme';
import { account } from '@/lib/account/api';
import { useAuth } from '@/lib/auth';
import { consult, errorStatus, errorText, friendlyError, people as peopleApi, type Person } from '@/lib/consult/api';
import { mapCreateError } from '@/lib/consult/bookingFlow';
import { bookingExtras, intakeError, intakeFromPerson, intakePatch, isFamilyPerson, type IntakeDraft } from '@/lib/consult/family';
import { formatPaise } from '@/lib/consult/format';
import { consultPrice, priceLines, walletRupeesToPaise } from '@/lib/consult/price';
import { sortPeople } from '@/lib/consult/people';
import { attemptVariant } from '@/lib/consult/idempotency';
import { forgetKey, keyFor, loadActiveBooking, saveActiveBooking } from '@/lib/consult/store';
import { serverNow } from '@/lib/consult/time';
import type { ConsultPromoQuote, DoctorPublicProfile, Slot } from '@/lib/consult/types';
import { allergyState, isSelfPerson } from '@/lib/health';
import { followUpParams } from '@/lib/consult/freeFollowUp';

export default function BookScreen() {
  // A follow-up (P12) is booked for the same person as the visit it follows.
  const { doctorId, slotId, patientId: wantedPatientId, followUpOf, until } = useLocalSearchParams<{ doctorId?: string; slotId?: string; patientId?: string; followUpOf?: string; until?: string }>();
  // Free follow-up of an earlier visit: same person, nothing to pay (the server checks the window).
  // Free mode needs the person too (the doctor screen always passes it).
  const free = wantedPatientId ? followUpParams({ followUpOf, until }) : null;
  const freeOf = free?.followUpOf;
  const { user, signOut } = useAuth();
  const userId = user?.id;

  const [doctor, setDoctor] = useState<DoctorPublicProfile | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [personId, setPersonId] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; myLink?: boolean } | null>(null);
  // One intake draft per family member picked, so switching people never loses what was typed.
  const [intakes, setIntakes] = useState<Record<string, IntakeDraft>>({});
  // People whose allergy question was skipped on this screen; asked again next booking.
  const [skippedAllergies, setSkippedAllergies] = useState<string[]>([]);
  // Something typed in the allergy card but not saved: Pay waits, so it isn't lost.
  const [allergyDraft, setAllergyDraft] = useState(false);
  // DocNow wallet: the balance in paise (null until loaded, or when it can't be read) and the tick.
  const [walletBalancePaise, setWalletBalancePaise] = useState<number | null>(null);
  const [useWallet, setUseWallet] = useState(false);
  // A promo code the server priced for this slot; its use is only taken when the booking is made.
  const [promo, setPromo] = useState<ConsultPromoQuote | null>(null);
  // "Share the health record", per person: unticked until ticked (DPDP Act consent), and one
  // person's yes never carries over to another. Kept per person, so going back to a locked try
  // shows the answer that try was sent with.
  const [sharedFor, setSharedFor] = useState<Record<string, boolean>>({});
  // A code being checked: Pay waits for its price. Offers are read again after a refusal.
  const [promoChecking, setPromoChecking] = useState(false);
  const [offersVersion, setOffersVersion] = useState(0);
  // A try whose outcome is unknown (timeout, still being set up, ...) keeps its key, so the retry
  // replays it. Flipping the wallet tick or the promo code would use another key and trip over that
  // try's own hold, so both stay as they were until a try settles. The wallet tick and the code are
  // shared by everyone on the screen, so the lock is too: changing them for another person and
  // coming back would otherwise mint a new key for the locked one.
  const [lockedFor, setLockedFor] = useState<string | null>(null);
  // A held try that was not paid (promo not applied) keeps its key too: the share tick stays as sent.
  const [shareHeldFor, setShareHeldFor] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    try {
      const w = await account.wallet();
      const paise = walletRupeesToPaise(w?.balance);
      setWalletBalancePaise(paise);
      if (paise === 0) setUseWallet(false);
    } catch {
      // No wallet line rather than a wrong one; paying by card still works.
      setWalletBalancePaise(null);
      setUseWallet(false);
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    account
      .wallet()
      .then((w) => { if (alive) setWalletBalancePaise(walletRupeesToPaise(w?.balance)); })
      .catch(() => { if (alive) setWalletBalancePaise(null); });
    return () => {
      alive = false;
    };
  }, [userId]);

  const backToDoctor = useCallback(
    (notice: string) => {
      if (doctorId) {
        router.replace({
          pathname: '/consult/doctor/[id]',
          params: { id: doctorId, notice, ...(wantedPatientId ? { patientId: wantedPatientId } : {}), ...(freeOf && until ? { followUpOf: freeOf, until } : {}) },
        });
      } else router.replace('/');
    },
    [doctorId, wantedPatientId, freeOf, until],
  );

  useEffect(() => {
    if (!userId) return;
    if (!doctorId || !slotId) {
      router.replace('/');
      return;
    }
    let alive = true;
    (async () => {
      // The same slot already has a saved booking, so go back to it instead of starting again.
      const saved = await loadActiveBooking();
      if (!alive) return;
      if (saved && saved.userId === userId && saved.slotId === slotId) {
        router.replace({ pathname: '/consult/booking/[id]', params: { id: saved.id } });
        return;
      }
      try {
        // A thin profile can not make a Self person, and that is fine to skip.
        const listPeople = peopleApi.ensureSelf().catch(() => undefined).then(() => peopleApi.list());
        const [d, slots, list] = await Promise.all([consult.doctor(doctorId), consult.slots(doctorId), listPeople]);
        if (!alive) return;
        const found = slots.find((s) => s.id === slotId);
        if (!found || Date.parse(found.startsAt) <= serverNow()) {
          backToDoctor('slot_gone');
          return;
        }
        // A free follow-up is for the person of the visit only.
        const sorted = sortPeople(freeOf ? list.filter((p) => p.id === wantedPatientId) : list);
        setDoctor(d);
        setSlot(found);
        setPeople(sorted);
        setPersonId((cur) => cur || sorted.find((p) => p.id === wantedPatientId)?.id || sorted[0]?.id || '');
      } catch (e) {
        if (!alive) return;
        if (errorStatus(e) === 404) backToDoctor('slot_gone');
        else setLoadError(friendlyError(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId, doctorId, slotId, backToDoctor, attempt, wantedPatientId, freeOf]);

  const person = people?.find((p) => p.id === personId) ?? null;
  const shareRecord = !!sharedFor[personId];
  const forFamily = !!person && isFamilyPerson(person);
  const intake = person ? (intakes[person.id] ?? intakeFromPerson(person)) : null;
  // Never-answered allergies: ask once here (skippable), so the doctor isn't left guessing. Family
  // members are asked in their intake below instead.
  const askAllergies = !!person && !forFamily && allergyState(person) === 'unknown' && !skippedAllergies.includes(person.id);

  async function pay() {
    if (!slot || !personId || !userId || busy || promoChecking) return;
    const invalid = forFamily && intake ? intakeError(intake) : null;
    if (invalid) {
      setProblem({ message: invalid });
      return;
    }
    if (askAllergies && allergyDraft) {
      setProblem({ message: 'Save your allergy answer, or press Skip for now, before paying.' });
      return;
    }
    setBusy(true);
    setProblem(null);
    const shown = consultPrice(Math.round((doctor?.consultationFee ?? 0) * 100), walletBalancePaise ?? 0, !freeOf && useWallet, freeOf ? undefined : promo?.discountPaise);
    const withWallet = !freeOf && shown.walletPaise > 0;
    const withPromo = freeOf ? null : promo;
    // How it is paid is part of the attempt: a different wallet choice or code is a new booking key.
    const variant = freeOf ? `followup-${freeOf}` : attemptVariant(withWallet, promo?.code);
    try {
      // The intake lives on the person, so the next booking for them starts filled in.
      if (forFamily && person && intake) {
        const saved = await peopleApi.updateIntake(person.id, intakePatch(intake, person));
        setPeople((cur) => (cur ? cur.map((p) => (p.id === saved.id ? { ...p, ...saved } : p)) : cur));
      }
      const key = await keyFor(slot.id, personId, variant);
      const res = await consult.createBooking({
        slotId: slot.id,
        patientId: personId,
        idempotencyKey: key,
        ...(withWallet ? { useWallet: true, expectedWalletPaise: shown.walletPaise } : {}),
        ...(withPromo ? { promoCode: withPromo.code, expectedDiscountPaise: shown.discountPaise } : {}),
        ...(freeOf ? { followUpOf: freeOf } : {}),
        ...(forFamily && intake ? bookingExtras(intake) : {}),
        shareRecord,
      });
      await saveActiveBooking({ id: res.consultationId, slotId: slot.id, patientId: personId, userId });
      // A free follow-up is final at once: a later free booking (after a cancel) needs a fresh key.
      if (freeOf) await forgetKey(slot.id, personId, variant);
      // Shown as free: never open checkout if the server did not make it free (an older server).
      if (freeOf && (res.status !== 'CONFIRMED' || (res.amountPaise ?? 0) > 0)) {
        setProblem({ message: 'This booking was not made free, so we did not open payment. It is held unpaid in My consultations and ends on its own if you leave it.', myLink: true });
        setBusy(false);
        return;
      }
      // A server that ignored the code (one without consult promos) would charge the full fee.
      // Never open checkout for an amount other than the one shown.
      if (withPromo && res.status === 'PENDING_PAYMENT' && (res.discountPaise ?? 0) !== shown.discountPaise) {
        setShareHeldFor(personId);
        setProblem({ message: `The ${withPromo.code} discount was not applied to this booking, so we did not open payment. It is held unpaid in My consultations and ends on its own if you leave it.`, myLink: true });
        setBusy(false);
        return;
      }
      // Replace, so back never returns to this screen. Covered in full by the wallet or a promo:
      // already confirmed, so there is no checkout to open.
      router.replace({
        pathname: '/consult/booking/[id]',
        params: res.status === 'CONFIRMED' ? { id: res.consultationId, booked: '1' } : { id: res.consultationId, pay: '1' },
      });
    } catch (e) {
      const action = mapCreateError(errorStatus(e), errorText(e));
      if (action.forgetKey) await forgetKey(slot.id, personId, variant);
      setLockedFor(action.forgetKey ? null : personId);
      const message = friendlyError(e);
      if (action.kind === 'promo_changed' && promo) {
        // Ask again what the code takes off now, and show the new amount before trying again.
        const code = promo.code;
        setOffersVersion((n) => n + 1);
        try {
          setPromo(await consult.checkPromo(code, slot.id));
          setProblem({ message: `The discount for ${code} just changed. Check the new amount below and try again.` });
        } catch (again) {
          // The code no longer works at all: say why, as for a refusal.
          setPromo(null);
          setProblem({ message: `${friendlyError(again).replace(/\.$/, '')}. The code was removed; check the new amount.` });
        }
      } else if (action.kind === 'promo_refused' && promo) {
        // The code stopped working (used up, expired) since it was applied: take it off, say why.
        setPromo(null);
        setOffersVersion((n) => n + 1);
        setProblem({ message: `${message.replace(/\.$/, '')}. The code was removed; check the new amount.` });
      } else if (action.kind === 'wallet_changed') {
        await loadWallet();
        setProblem({ message: 'Your wallet balance just changed. Check the amount below and try again.' });
      } else if (action.kind === 'slot_taken') backToDoctor('slot_taken');
      else if (action.kind === 'login') {
        setProblem({ message: 'Your session ended. Please log in again.' });
        void signOut();
      } else if (action.kind === 'too_many') setProblem({ message, myLink: true });
      else if (action.kind === 'busy') setProblem({ message: 'The payment service is busy. Please try again in a moment.' });
      else if (action.kind === 'ended') setProblem({ message: 'That booking ended. Press Pay to start a fresh one.' });
      else setProblem({ message });
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <View style={styles.pad}>
        <ErrorState message={loadError} onRetry={() => { setLoadError(null); setAttempt((n) => n + 1); }} />
      </View>
    );
  }
  if (!doctor || !slot || !people) return <LoadingBlock label="Getting your booking ready" />;

  const price = freeOf
    ? { feePaise: 0, discountPaise: 0, walletPaise: 0, payPaise: 0 }
    : consultPrice(Math.round(doctor.consultationFee * 100), walletBalancePaise ?? 0, useWallet, promo?.discountPaise);
  const fromWallet = price.walletPaise > 0;
  const reduced = fromWallet || price.discountPaise > 0;
  const nothingByCard = price.payPaise === 0;
  // The ₹1 card minimum can leave the wallet nothing to pay (a fee of ₹1 or less), and a promo can
  // cover it all: no tick then.
  const walletUsable = !freeOf && consultPrice(price.feePaise, walletBalancePaise ?? 0, true, promo?.discountPaise).walletPaise > 0;
  const walletLocked = lockedFor !== null;
  const payLabel = freeOf ? 'Book free follow-up' : !nothingByCard
    ? `Pay ${formatPaise(price.payPaise)}`
    : fromWallet ? `Book · ${formatPaise(price.walletPaise)} from wallet` : 'Book · nothing to pay';
  const payBlocked = !personId || busy || promoChecking;
  const busyLabel = nothingByCard ? 'Booking' : 'Getting your payment ready';
  const note = freeOf ? 'Free follow-up with the same doctor. Confirmed at once.' : !nothingByCard
    ? 'Your time is held for a few minutes while you pay.'
    : fromWallet ? 'Paid from your DocNow wallet. Confirmed at once.' : 'Covered by your promo code. Confirmed at once.';
  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.flex}>
      <Text style={styles.h1} accessibilityRole="header">{freeOf ? 'Review your free follow-up' : 'Review and pay'}</Text>
      <BookingSummary
        doctorName={doctor.displayName}
        specialty={doctor.specialty.name}
        startsAt={slot.startsAt}
        endsAt={slot.endsAt}
        lines={freeOf ? undefined : priceLines(price, formatPaise, promo?.code)}
        amountLabel={freeOf ? 'Free follow-up' : reduced ? 'To pay now' : 'Fee'}
        amount={formatPaise(price.payPaise)}
      />

      {freeOf ? null : (
        <PromoBox
          doctorId={doctor.id}
          slotId={slot.id}
          applied={promo}
          onChange={setPromo}
          disabled={busy || walletLocked}
          onCheckingChange={setPromoChecking}
          refreshKey={offersVersion}
        />
      )}

      {walletUsable ? (
        <View style={styles.wallet}>
          <WalletToggle balancePaise={walletBalancePaise ?? 0} checked={useWallet} onChange={setUseWallet} price={price} disabled={busy || walletLocked} />
        </View>
      ) : null}
      {walletLocked && !freeOf ? <Text style={styles.sub}>Your last try may still be going through, so try again with the same choice.</Text> : null}

      <View style={styles.card}>
        {freeOf ? (
          people[0] ? (
            <Text style={styles.h2}>Visit is for {people[0].name}</Text>
          ) : (
            <Text style={styles.sub}>This free follow-up is for the person of the earlier visit, who is no longer in your profile.</Text>
          )
        ) : (
          <PersonPicker people={people} value={personId} onChange={setPersonId} onAdd={() => setAddOpen(true)} />
        )}
      </View>

      {askAllergies && person ? (
        <View style={styles.card} testID="book-allergies">
          <Text style={styles.h2} accessibilityRole="header">Do you have any allergies?</Text>
          <Text style={styles.sub}>The doctor checks this before prescribing.</Text>
          <HealthDetailsForm
            key={person.id}
            person={person}
            mode="allergies"
            saveLabel="Save allergies"
            onSkip={() => {
              setAllergyDraft(false);
              setSkippedAllergies((cur) => [...cur, person.id]);
            }}
            onDirtyChange={setAllergyDraft}
            onSaved={(saved) => {
              setAllergyDraft(false);
              setPeople((cur) => (cur ? cur.map((p) => (p.id === saved.id ? { ...p, ...saved } : p)) : cur));
            }}
          />
        </View>
      ) : null}

      {forFamily && person && intake ? (
        <FamilyIntakeSheet
          person={person}
          value={intake}
          onChange={(update) => setIntakes((cur) => ({ ...cur, [person.id]: update(cur[person.id] ?? intakeFromPerson(person)) }))}
        />
      ) : null}

      {person ? (
        <ShareRecordToggle
          doctorName={doctor.displayName}
          forName={isSelfPerson(person) ? undefined : person.name}
          checked={shareRecord}
          onChange={(on) => setSharedFor((cur) => ({ ...cur, [person.id]: on }))}
          // A retry replays the unsettled try with the answer it was sent with: no change till then.
          disabled={busy || lockedFor === person.id || shareHeldFor === person.id}
        />
      ) : null}

      {problem ? (
        <View style={styles.problem} accessibilityRole="alert">
          <Text style={styles.problemText}>{problem.message}</Text>
          {problem.myLink ? (
            <Pressable onPress={() => router.push('/consult/my')} accessibilityRole="link" accessibilityLabel="Go to My consultations">
              <Text style={styles.problemLink}>Go to My consultations</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <Pressable
        style={[styles.button, payBlocked && styles.disabled]}
        disabled={payBlocked}
        onPress={pay}
        accessibilityRole="button"
        accessibilityLabel={busy ? busyLabel : payLabel}
        accessibilityState={{ disabled: payBlocked, busy }}>
        {busy ? <ActivityIndicator color={Colors.primaryForeground} /> : <Text style={styles.buttonText}>{payLabel}</Text>}
      </Pressable>
      <Text style={styles.note}>{note}</Text>

      <AddPersonSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(p) => {
          setPeople((cur) => sortPeople([...(cur ?? []), p]));
          setPersonId(p.id);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  pad: { padding: 16 },
  content: { padding: 16, gap: 16 },
  h1: { fontSize: 22, fontWeight: '700', color: Colors.foreground },
  h2: { fontSize: 17, fontWeight: '700', color: Colors.foreground },
  card: { gap: 8, padding: 16, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.muted },
  problem: { gap: 6, padding: 14, borderRadius: Radius.lg, backgroundColor: '#fef2f2' },
  problemText: { color: Colors.destructive, fontWeight: '600' },
  problemLink: { color: Colors.destructive, fontWeight: '700', textDecorationLine: 'underline' },
  button: { alignItems: 'center', padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.primary },
  buttonText: { color: Colors.primaryForeground, fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.5 },
  note: { textAlign: 'center', fontSize: 12, color: Colors.mutedForeground },
  wallet: { gap: 6 },
  sub: { fontSize: 13, color: Colors.mutedForeground, marginBottom: 4 },
});
