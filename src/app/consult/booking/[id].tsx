import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { BookingSummary } from '@/components/consult/booking-summary';
import { CallRoomView } from '@/components/consult/call-room-view';
import { CancelSheet } from '@/components/consult/cancel-sheet';
import { ChangeTimeSheet } from '@/components/consult/change-time-sheet';
import { ChatPanel } from '@/components/consult/chat-panel';
import { BookedForYouBadge, FamilyAcceptCard, ShareCallLinkButton } from '@/components/consult/family-access';
import { JoinPanel } from '@/components/consult/join-panel';
import { PatientPrescription } from '@/components/consult/patient-prescription';
import { PrescriptionTimeline } from '@/components/consult/prescription-timeline';
import { QuestionsNotepad } from '@/components/consult/questions-notepad';
import { RateDoctorCard } from '@/components/consult/rate-doctor-card';
import { FollowUpCard } from '@/components/consult/follow-up-card';
import { FreeFollowUpCard } from '@/components/consult/free-follow-up-card';
import { MedicineRemindersCard } from '@/components/consult/medicine-reminders-card';
import { InCallDelay, WaitingRoom } from '@/components/consult/waiting-room';
import { RecordSharingCard } from '@/components/records/record-sharing-card';
import { CheckingNotice, ConfirmingNotice, PaymentStatus } from '@/components/consult/payment-status';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { NotificationPrompt } from '@/components/notifications/notification-prompt';
import { Colors, Radius } from '@/constants/theme';
import { useBookingFlow } from '@/hooks/use-booking-flow';
import { useServerNow } from '@/hooks/use-server-now';
import { consult } from '@/lib/consult/api';
import { formatCountdown } from '@/lib/consult/bookingFlow';
import { canChangeTime, changeTimeRules } from '@/lib/consult/changeTime';
import { CHAT_STATUSES, LIVE_CHAT_STATUSES } from '@/lib/consult/chat';
import { formatPaise } from '@/lib/consult/format';
import { bookedPriceLines, refundDestination } from '@/lib/consult/price';
import { showSharingCard } from '@/lib/consult/records';
import { statusInfo } from '@/lib/consult/status';
import { formatIstDateTime } from '@/lib/consult/time';
import type { BookingView, JoinResponse } from '@/lib/consult/types';
import { showWaitingRoom } from '@/lib/consult/waitingRoom';

const REFUND_TEXT = {
  PENDING: 'Refund on its way',
  PROCESSED: 'Refund sent to your original payment method',
  FAILED: 'Refund needs a manual step. Our team has been told.',
} as const;

function RefundLine({ booking }: { booking: BookingView }) {
  if (booking.refundPaise <= 0) return null;
  // Part of it went back to the wallet: say where each part goes, not "original payment method".
  if ((booking.walletRefundPaise ?? 0) > 0) {
    const done = booking.refundStatus === 'PROCESSED';
    const where = `Refund ${done ? 'sent' : 'on its way'}: ${refundDestination(booking.refundPaise, booking.walletRefundPaise, formatPaise)}.`;
    const wallet = `${where}${booking.refundStatus === 'FAILED' ? ' Part of it needs a manual step. Our team has been told.' : ''}`;
    return <Text style={styles.refund} accessibilityLabel={wallet}>{wallet}</Text>;
  }
  const text = `${formatPaise(booking.refundPaise)}: ${booking.refundStatus ? REFUND_TEXT[booking.refundStatus] : 'Refund being prepared'}`;
  return (
    <Text style={styles.refund} accessibilityLabel={text}>{text}</Text>
  );
}

export default function BookingScreen() {
  const { id, pay: payParam, booked: bookedParam, join: joinParam, change: changeParam, review: reviewParam, followup: followUpParam, medicines: medicinesParam } =
    useLocalSearchParams<{ id: string; pay?: string; booked?: string; join?: string; change?: string; review?: string; followup?: string; medicines?: string }>();
  const autoPay = payParam === '1';
  // Straight from booking (covered by the wallet or a promo, or an instant request that was paid).
  const justBooked = bookedParam === '1';
  // From My Consultations: open the change-time sheet straight away.
  const autoChange = changeParam === '1';
  const flow = useBookingFlow(id, true);
  const autoOpened = useRef(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [movedTo, setMovedTo] = useState<string | null>(null);
  // Why the last change was refused when the booking can no longer move (cutoff, limit, changed elsewhere).
  const [changeNote, setChangeNote] = useState<string | null>(null);
  const autoChangeOpened = useRef(false);
  // A "rate your doctor" link (?review=1) scrolls to the card. Content above it (prescription, chat) loads
  // after it, so it follows the card for a few seconds, until the user scrolls by hand.
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const reviewFollow = useRef<{ until: number } | 'off' | null>(null);
  // The same for the follow-up reminder link (?followup=1, P12).
  const followUpFollow = useRef<{ until: number } | 'off' | null>(null);
  // And for medicine and refill reminders (?medicines=1, P12 S2).
  const medicinesFollow = useRef<{ until: number } | 'off' | null>(null);
  const keepInView = (e: LayoutChangeEvent, wanted: boolean, follow: typeof reviewFollow) => {
    if (!wanted || follow.current === 'off') return;
    const now = Date.now();
    if (follow.current === null) follow.current = { until: now + 5_000 };
    else if (now > follow.current.until) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 16), animated: true });
  };
  const [activeCall, setActiveCall] = useState<JoinResponse | null>(null);
  const chat = useMemo(() => consult.chat(id), [id]);
  const queryClient = useQueryClient();
  const { booking, decision, pay } = flow;

  // Opens checkout once, right after the booking is created.
  useEffect(() => {
    if (autoPay && !autoOpened.current && decision?.kind === 'pay') {
      autoOpened.current = true;
      void pay();
    }
  }, [autoPay, decision?.kind, pay]);

  const changeAllowed = !!booking && canChangeTime(booking);
  useEffect(() => {
    if (autoChange && !autoChangeOpened.current && changeAllowed) {
      autoChangeOpened.current = true;
      setChangeOpen(true);
    }
  }, [autoChange, changeAllowed]);

  const busyPaying = flow.opening || decision?.kind === 'poll';
  // Back stays on this screen while checkout is open or a payment check is running.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => busyPaying);
    return () => sub.remove();
  }, [busyPaying]);

  const options = <Stack.Screen options={{ headerBackVisible: !busyPaying, gestureEnabled: !busyPaying }} />;

  // The waiting room takes over 15 minutes before the start; re-checked every 15 seconds.
  const now = useServerNow(15_000);
  const waiting = !!booking && decision?.kind === 'result' && showWaitingRoom(booking, now);

  // While waiting, re-read the booking so "doctor is in the room" and late options appear on time.
  const pollBooking = useEffectEvent(() => void flow.refetch());
  const inCall = activeCall !== null;
  // P12 S2: not for a family member who has not accepted the booking yet (the server would 404 anyway).
  const medicineCard = booking && booking.familyAccess !== 'pending' ? (
    <MedicineRemindersCard bookingId={booking.consultationId} onLayout={(e) => keepInView(e, medicinesParam === '1', medicinesFollow)} />
  ) : null;
  useEffect(() => {
    if (!waiting || inCall) return;
    const t = setInterval(pollBooking, 10_000);
    return () => clearInterval(t);
  }, [waiting, inCall]);

  const afterDelayAction = () => {
    setActiveCall(null);
    void flow.refetch();
    void queryClient.invalidateQueries({ queryKey: ['consult', 'bookings'] });
  };

  if (flow.loading && !booking) return <LoadingBlock label="Loading booking" />;
  if (!booking || !decision) {
    return (
      <View style={styles.pad}>
        {options}
        <ErrorState message={flow.error?.message ?? 'We could not load this booking.'} onRetry={() => void flow.refetch()} />
      </View>
    );
  }

  // Family member who has not confirmed yet: doctor and time only, and the one-time question.
  if (booking.isBookedForYou && booking.familyAccess === 'pending') {
    return (
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        {options}
        <FamilyAcceptCard
          booking={booking}
          onDone={(accepted) => {
            if (accepted) void flow.refetch();
            else router.replace('/(tabs)');
          }}
        />
      </ScrollView>
    );
  }
  const forYou = !!booking.isBookedForYou;
  const forFamily = !forYou && !!booking.guestJoinUrl;

  const info = statusInfo(booking.status);
  const fresh = autoPay || justBooked || flow.paidHere;
  const paidButUnsettled = booking.status === 'PENDING_PAYMENT' && (booking.paymentCaptured || flow.paidHere);
  const summary = (
    <BookingSummary
      doctorName={booking.doctorName}
      specialty={booking.specialty}
      startsAt={booking.startsAt}
      endsAt={booking.endsAt}
      personName={booking.patientName}
      {...(booking.isFollowUp ? { amountLabel: 'Free follow-up', amount: formatPaise(0) } : bookedPriceLines(booking, formatPaise))}
    />
  );

  // Paying, refunds and cancelling belong to the booker; the family member only attends.
  const canCancel = !forYou && info.canCancel && decision.kind !== 'poll' && !booking.underStaffCheck && !paidButUnsettled;

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.flex}
      contentContainerStyle={styles.content}
      // The review box sits low on the page: a tap on Send must send, not just close the keyboard.
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      onScrollBeginDrag={() => {
        reviewFollow.current = 'off';
        followUpFollow.current = 'off';
        medicinesFollow.current = 'off';
      }}>
      {options}
      {decision.kind === 'pay' && (
        <>
          <Text style={styles.h1} accessibilityRole="header">Complete your payment</Text>
          <View style={styles.timer} accessible accessibilityLabel={`Your time is held for ${formatCountdown(flow.secondsLeft)}`}>
            <Text style={styles.small}>Your time is held for</Text>
            <Text style={styles.count} importantForAccessibility="no">{formatCountdown(flow.secondsLeft)}</Text>
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.hidden}>{flow.announcement}</Text>
          {summary}
          {flow.payNote ? <Text style={styles.note} accessibilityRole="alert">{flow.payNote}</Text> : null}
          <Pressable
            style={[styles.button, flow.opening && styles.disabled]}
            disabled={flow.opening}
            onPress={() => void pay()}
            accessibilityRole="button"
            accessibilityLabel={flow.opening ? 'Opening payment' : `Pay ${formatPaise(booking.amountPaise)}`}
            accessibilityState={{ disabled: flow.opening, busy: flow.opening }}>
            {flow.opening ? <ActivityIndicator color={Colors.primaryForeground} /> : <Text style={styles.buttonText}>Pay {formatPaise(booking.amountPaise)}</Text>}
          </Pressable>
        </>
      )}
      {decision.kind === 'poll' && (
        <>
          {booking.paymentCaptured || flow.paidHere ? <ConfirmingNotice /> : <CheckingNotice />}
          {summary}
          <View style={[styles.button, styles.disabled]} accessibilityRole="button" accessibilityLabel="Pay, not available right now" accessibilityState={{ disabled: true }}>
            <Text style={styles.buttonText}>Pay</Text>
          </View>
        </>
      )}
      {decision.kind === 'result' && (
        <>
          {forYou ? <BookedForYouBadge booking={booking} /> : <PaymentStatus result={decision.result} fresh={fresh} statusLabel={info.label} doctorId={booking.doctorId} />}
          {summary}
          {forYou ? null : <RefundLine booking={booking} />}
          {/* Only while the booking still sits at the moved-to time (not after a cancel or another move). */}
          {movedTo && booking.status === 'CONFIRMED' && Date.parse(booking.startsAt) === Date.parse(movedTo) ? (
            <Notice tone="success">Moved to {formatIstDateTime(movedTo)}. Dr. {booking.doctorName} has the new time.</Notice>
          ) : null}
          {!forYou && booking.status === 'CONFIRMED' && booking.selfReschedule && !booking.isInstant && !waiting ? (
            <View style={styles.changeCard} testID="change-time-card">
              <Text style={styles.changeTitle}>Need another time?</Text>
              <Text style={styles.changeBody}>
                {booking.selfReschedule.allowed ? changeTimeRules(booking.selfReschedule) : booking.selfReschedule.reason}
              </Text>
              {changeNote ? <Notice tone="warning">{changeNote}</Notice> : null}
              {changeAllowed ? (
                <ActionButton
                  label="Change time"
                  variant="soft"
                  onPress={() => {
                    setChangeNote(null);
                    setChangeOpen(true);
                  }}
                />
              ) : null}
            </View>
          ) : null}
          {showSharingCard(booking.recordSharing) ? (
            <RecordSharingCard
              // A new answer from the server (here or on the web) starts the card again from it.
              key={`${booking.consultationId}-${booking.recordSharing.shared}-${booking.status}-${booking.recordSharing.until}-${booking.recordSharing.lastViewedAt}-${booking.recordSharing.canShare}`}
              bookingId={booking.consultationId}
              doctorName={booking.doctorName}
              patientName={booking.patientName}
              // The account holder's own booking says "my", as on Review and pay.
              forName={forFamily ? booking.patientName : undefined}
              sharing={booking.recordSharing}
              onChanged={() => void flow.refetch()}
            />
          ) : null}
          {forFamily && ['CONFIRMED', 'RESCHEDULED', 'WAITING', 'IN_PROGRESS'].includes(booking.status) ? (
            <View style={styles.familyCard}>
              <Text style={styles.familyTitle}>
                {booking.familyLinked ? `✓ ${booking.patientName} has this booking on their phone` : `Send ${booking.patientName} the call link`}
              </Text>
              {booking.familyDeclined ? (
                <Text style={styles.familyWarn} accessibilityRole="alert">
                  The number you gave said this is not them. Please check {booking.patientName}&apos;s number in your family profiles.
                </Text>
              ) : (
                <Text style={styles.familyBody}>
                  {booking.familyPhone
                    ? `We send it on WhatsApp to +91 ${booking.familyPhone}. You can also forward it yourself; no app or login is needed.`
                    : 'They can join from this link on any phone, with no app or login.'}
                  {booking.isCaregiverJoined ? ' You can join too, from this screen, to assist.' : ''}
                </Text>
              )}
              <ShareCallLinkButton booking={booking} />
            </View>
          ) : null}
          {waiting && booking.type !== 'CHAT' ? (
            <WaitingRoom
              booking={booking}
              join={(consent) => consult.join(booking.consultationId, consent)}
              onJoined={(res) => setActiveCall(res)}
              inCall={inCall}
              autoJoin={joinParam === '1'}
              onResolved={afterDelayAction}
            />
          ) : (
            <JoinPanel
              status={booking.status}
              type={booking.type}
              startsAt={booking.startsAt}
              endsAt={booking.endsAt}
              join={(consent) => consult.join(booking.consultationId, consent)}
              onJoined={(res) => setActiveCall(res)}
              autoJoin={joinParam === '1'}
              consultationId={booking.consultationId}
              doctorName={booking.doctorName}
            />
          )}
          {/* Outside the call: messages sent while waiting, then the read-only transcript. In the call it moves into the room. */}
          {!inCall && CHAT_STATUSES.includes(booking.status) ? (
            <ChatPanel api={chat} live={LIVE_CHAT_STATUSES.includes(booking.status)} hideWhenEmpty />
          ) : null}
          {booking.status === 'CONFIRMED' || booking.status === 'WAITING' ? (
            <NotificationPrompt
              title="Know the moment your doctor joins"
              body="Turn on notifications for a 10-minute reminder and an alert when your doctor is waiting in the room."
            />
          ) : null}
          {booking.status === 'COMPLETED' ? (
            <>
              <PrescriptionTimeline booking={booking} onRefresh={() => void flow.refetch()} />
              {booking.hasPrescription || booking.rxStatus === 'ISSUED' ? (
                <>
                  <PatientPrescription bookingId={booking.consultationId} />
                  {medicineCard}
                </>
              ) : null}
            </>
          ) : booking.hasPrescription ? (
            <>
              <PatientPrescription bookingId={booking.consultationId} />
              {medicineCard}
            </>
          ) : booking.status === 'IN_PROGRESS' || booking.status === 'WAITING' ? (
            <View style={styles.waitingCard}>
              <Text style={styles.waitingText}>Your prescription will appear here once the doctor signs and issues it.</Text>
              <Pressable style={styles.refreshBtn} onPress={() => void flow.refetch()}>
                <Text style={styles.refreshBtnText}>Check again</Text>
              </Pressable>
            </View>
          ) : null}
          {booking.review ? (
            <RateDoctorCard
              bookingId={booking.consultationId}
              doctorName={booking.doctorName}
              state={booking.review}
              onReviewed={() => void flow.refetch()}
              onStale={() => void flow.refetch()}
              onLayout={(e) => keepInView(e, reviewParam === '1', reviewFollow)}
            />
          ) : null}
          {booking.followUp && booking.familyAccess !== 'pending' ? (
            <FollowUpCard
              followUp={booking.followUp}
              doctorId={booking.doctorId}
              doctorName={booking.doctorName}
              patientId={booking.patientId}
              canBook={!booking.familyAccess}
              onLayout={(e) => keepInView(e, followUpParam === '1', followUpFollow)}
              {...(booking.freeFollowUp?.state === 'AVAILABLE' ? { free: { visitId: booking.freeFollowUp.visitId, until: booking.freeFollowUp.until, rebook: booking.freeFollowUp.kind === 'REBOOK' } } : {})}
            />
          ) : null}
          {/* Booker only (the server leaves it out for family): free visit, rebook, or query. One
              book button: while the doctor's follow-up card can book, it books the free one. */}
          {booking.freeFollowUp && !(booking.freeFollowUp.state === 'AVAILABLE' && booking.followUp && !booking.followUp.booked && !booking.familyAccess) ? (
            <FreeFollowUpCard freeFollowUp={booking.freeFollowUp} doctorName={booking.doctorName} bookingId={booking.consultationId} onChange={() => void flow.refetch()} />
          ) : null}
        </>
      )}
      {canCancel && (
        <Pressable
          style={styles.outline}
          onPress={() => setCancelOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={booking.status === 'PENDING_PAYMENT' ? 'Cancel this booking' : 'Cancel consultation'}>
          <Text style={styles.outlineText}>{booking.status === 'PENDING_PAYMENT' ? 'Cancel this booking' : 'Cancel consultation'}</Text>
        </Pressable>
      )}
      {booking.selfReschedule ? (
        <ChangeTimeSheet
          visible={changeOpen}
          booking={{ ...booking, selfReschedule: booking.selfReschedule }}
          onClose={() => setChangeOpen(false)}
          onStale={(message) => {
            setChangeOpen(false);
            setChangeNote(message);
            void flow.refetch();
            void queryClient.invalidateQueries({ queryKey: ['consult', 'bookings'] });
          }}
          onChanged={(b) => {
            setChangeOpen(false);
            setChangeNote(null);
            setMovedTo(b.startsAt);
            void flow.refetch();
            void queryClient.invalidateQueries({ queryKey: ['consult', 'bookings'] });
            // The doctor's free times changed: the new one is taken, the old one is free again.
            void queryClient.invalidateQueries({ queryKey: ['consult', 'slots', booking.doctorId] });
          }}
        />
      ) : null}
      <CancelSheet
        visible={cancelOpen}
        bookingId={booking.consultationId}
        unpaid={booking.status === 'PENDING_PAYMENT'}
        freeByPromo={(booking.discountPaise ?? 0) > 0 && booking.amountPaise === 0 && (booking.walletPaise ?? 0) === 0}
        onClose={() => setCancelOpen(false)}
        onCancelled={() => {
          void flow.refetch();
          void queryClient.invalidateQueries({ queryKey: ['consult', 'bookings'] });
        }}
      />
      <CallRoomView
        visible={activeCall !== null}
        url={activeCall?.url ?? ''}
        token={activeCall?.token ?? ''}
        role={activeCall?.role ?? 'patient'}
        consultationId={booking.consultationId}
        otherPartyName={`Dr. ${booking.doctorName}`}
        toolsLabel="My questions"
        renderTools={() => <QuestionsNotepad consultationId={booking.consultationId} inCall />}
        chat={chat}
        renderWaitingAid={({ doctorPresent }) => (
          <InCallDelay booking={booking} doctorPresent={doctorPresent} onResolved={afterDelayAction} />
        )}
        onLeave={() => {
          setActiveCall(null);
          void flow.refetch();
          void queryClient.invalidateQueries({ queryKey: ['consult', 'bookings'] });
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
  timer: { alignItems: 'center', padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.primaryTint },
  small: { fontSize: 12, color: Colors.mutedForeground },
  count: { fontSize: 32, fontWeight: '900', color: Colors.primary },
  hidden: { height: 0, opacity: 0 },
  note: { padding: 14, borderRadius: Radius.lg, backgroundColor: '#fef3c7', color: '#92400e', fontWeight: '600' },
  refund: { padding: 14, borderRadius: Radius.lg, backgroundColor: Colors.primaryTint, fontWeight: '600', color: Colors.foreground },
  button: { alignItems: 'center', padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.primary },
  buttonText: { color: Colors.primaryForeground, fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.5 },
  outline: { alignItems: 'center', padding: 16, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.primary },
  outlineText: { color: Colors.primary, fontWeight: '700' },
  waitingCard: {
    padding: 16,
    borderRadius: Radius.xl,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: Colors.muted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  changeCard: { gap: 8, padding: 16, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.muted, backgroundColor: Colors.background },
  changeTitle: { fontSize: 15, fontWeight: '700', color: Colors.foreground },
  changeBody: { fontSize: 13, color: Colors.mutedForeground, lineHeight: 18 },
  familyCard: { gap: 8, padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.primaryTint, borderWidth: 1, borderColor: Colors.primarySubtle },
  familyTitle: { fontSize: 15, fontWeight: '800', color: Colors.primary },
  familyBody: { fontSize: 13, color: Colors.foreground, lineHeight: 18 },
  familyWarn: { fontSize: 13, color: Colors.destructive, fontWeight: '600' },
  waitingText: {
    flex: 1,
    fontSize: 13,
    color: Colors.mutedForeground,
  },
  refreshBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  refreshBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },
});
