// Adapted from docnowtesting/client/src/hooks/useBookingFlow.ts for React Native.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import {
  announceThreshold, applyVerifyHint, decide, isFinalResult, LATE_WATCH_INTERVAL_MS, LATE_WATCH_MAX_TICKS,
  POLL_INTERVAL_MS, RECENT_CHECKOUT_POLL_MS, recentCheckout, startsConfirming, type Decision,
} from '@/lib/consult/bookingFlow';
import { consult, errorStatus, friendlyError } from '@/lib/consult/api';
import { acquire, checkoutKey, release } from '@/lib/consult/checkoutLock';
import { clearActiveBooking, forgetKeys, loadActiveBooking, loadCheckoutOpened, markCheckoutOpened } from '@/lib/consult/store';
import { secondsUntil, serverNow } from '@/lib/consult/time';
import type { BookingView, VerifyOutcome } from '@/lib/consult/types';
import { openCheckout, type PaymentResult } from '@/lib/razorpay';
import { reportError } from '@/lib/report';
import { useAppActive } from './use-app-active';

const DISMISS_RECHECK_MS = [3000, 4000];

/** Drives one booking from the pay screen to a settled result. The server's booking is the truth. */
export function useBookingFlow(id: string, enabled: boolean) {
  const { user } = useAuth();
  const userId = user?.id;
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [confirmStartedAt, setConfirmStartedAt] = useState<number | null>(null);
  const [hint, setHint] = useState<VerifyOutcome | null>(null);
  const [payNote, setPayNote] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [checkoutOpenedAt, setCheckoutOpenedAt] = useState<number | null>(null);
  const alive = useRef(true);
  const lastSeconds = useRef<number | null>(null);
  const watching = useRef(false);

  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++loadSeq.current;
    try {
      const view = await consult.booking(id);
      if (!alive.current) return null;
      // An older answer must not overwrite a newer one.
      if (mine !== loadSeq.current) return view;
      setBooking(view);
      setError(null);
      return view;
    } catch (e) {
      if (alive.current) setError({ message: friendlyError(e), status: errorStatus(e) });
      if (errorStatus(e) === 404) {
        const saved = await loadActiveBooking();
        // Someone else's booking answers 404, so only the owner's record may be cleared.
        if (saved?.id === id && saved.userId === userId) await clearActiveBooking();
      }
      return null;
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [id, userId]);

  // The screen re-reads at once when the app returns, since a UPI app may have settled things.
  const active = useAppActive(() => {
    if (enabled) void load();
  });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    // The first read starts a fetch; state is only set after it resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled) void load();
  }, [enabled, load]);

  const decision: Decision | null = useMemo(() => {
    if (!booking) return null;
    return applyVerifyHint(decide(booking, { nowMs: serverNow(now), confirmStartedAt }), hint);
  }, [booking, now, confirmStartedAt, hint]);

  // The clock only matters while the hold countdown shows.
  const ticking = active && decision?.kind === 'pay';
  useEffect(() => {
    if (!ticking) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);

  // A payment seen on the server starts the 60 second confirming window, while the booking is still
  // settling or after paying from this screen (a UPI payment can land after checkout closes).
  const payStarted = useRef(false);
  useEffect(() => {
    if (!booking || confirmStartedAt !== null) return;
    if (startsConfirming(booking, payStarted.current)) setConfirmStartedAt(serverNow());
  }, [booking, confirmStartedAt]);

  // Timer reads skip a tick while one is still in flight, so slow networks never stack requests.
  const watchLoad = useCallback(async () => {
    if (watching.current) return;
    watching.current = true;
    try {
      await load();
    } finally {
      watching.current = false;
    }
  }, [load]);

  // Restores the last checkout time after an app kill, so Pay is not offered as a fresh start.
  useEffect(() => {
    let live = true;
    void loadCheckoutOpened(id).then((at) => {
      if (live && at !== null) setCheckoutOpenedAt((cur) => cur ?? at);
    });
    return () => {
      live = false;
    };
  }, [id]);

  const payStillLanding = decision?.kind === 'pay' && recentCheckout(checkoutOpenedAt, serverNow(now));
  useEffect(() => {
    if (!payStillLanding || !active) return;
    const t = setInterval(() => void watchLoad(), RECENT_CHECKOUT_POLL_MS);
    return () => clearInterval(t);
  }, [payStillLanding, active, watchLoad]);

  const polling = decision?.kind === 'poll' && active;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void watchLoad(), POLL_INTERVAL_MS);
    return () => clearInterval(t);
  }, [polling, watchLoad]);

  const result = decision?.kind === 'result' ? decision.result : null;

  // A late webhook can still settle these, so keep checking slowly for a while.
  const lateWatch = (result === 'still_confirming' || result === 'hold_ended') && active;
  useEffect(() => {
    if (!lateWatch) return;
    let ticks = 0;
    const t = setInterval(() => {
      ticks += 1;
      if (ticks > LATE_WATCH_MAX_TICKS) clearInterval(t);
      else void watchLoad();
    }, LATE_WATCH_INTERVAL_MS);
    return () => clearInterval(t);
  }, [lateWatch, watchLoad]);

  useEffect(() => {
    if (!result || !isFinalResult(result)) return;
    void (async () => {
      const saved = await loadActiveBooking();
      if (saved?.id !== id || saved.userId !== userId) return;
      // A settled booking must not hand its key to the next attempt, booked ones included:
      // after a later cancel, rebooking that slot replayed the dead key and hit "booking ended".
      await forgetKeys(saved.slotId, saved.patientId);
      const current = await loadActiveBooking();
      if (current?.id === id) await clearActiveBooking();
    })();
  }, [result, id, userId]);

  const secondsLeft = booking ? secondsUntil(booking.holdExpiresAt, now) : 0;
  useEffect(() => {
    if (decision?.kind !== 'pay') {
      lastSeconds.current = null;
      return;
    }
    const crossed = announceThreshold(lastSeconds.current, secondsLeft);
    lastSeconds.current = secondsLeft;
    if (crossed === null) return;
    setAnnouncement(crossed === 0 ? 'Your hold has ended.' : `${crossed / 60} ${crossed === 60 ? 'minute' : 'minutes'} left to pay.`);
  }, [secondsLeft, decision?.kind]);

  const onPaid = useCallback(
    async (res: PaymentResult) => {
      setPayNote(null);
      setConfirmStartedAt(serverNow());
      try {
        const out = await consult.verify(id, res);
        if (alive.current) setHint(out.outcome);
      } catch (e) {
        reportError(e, { area: 'payment', tags: { flow: 'consult', stage: 'verify' } });
        // A 5xx or timeout says nothing, so the poll decides. A 4xx is the server's answer: this
        // payment will never confirm, so say why instead of "confirming" for ten minutes.
        const status = errorStatus(e);
        if (status && status >= 400 && status < 500 && alive.current) {
          setConfirmStartedAt(null);
          setPayNote(`We could not accept this payment: ${friendlyError(e)} If money was taken, it is refunded automatically.`);
        }
      }
      await load();
    },
    [id, load],
  );

  const pay = useCallback(async () => {
    const lockId = checkoutKey(id);
    if (!booking || opening || !acquire(lockId)) return;
    payStarted.current = true;
    setPayNote(null);
    const fresh = await load();
    if (!fresh) {
      release(lockId);
      if (alive.current) setPayNote('We could not check your booking. Check your connection and try again.');
      return;
    }
    if (decide(fresh, { nowMs: serverNow(), confirmStartedAt }).kind !== 'pay') {
      release(lockId);
      return;
    }
    if (!fresh.razorpayOrderId || !fresh.keyId) {
      release(lockId);
      setPayNote('This booking is not ready for payment. Please try again in a moment.');
      return;
    }
    setOpening(true);
    const openedAt = serverNow();
    setCheckoutOpenedAt(openedAt);
    await markCheckoutOpened(id, openedAt);
    try {
      const outcome = await openCheckout({
        keyId: fresh.keyId,
        orderId: fresh.razorpayOrderId,
        amountPaise: fresh.amountPaise,
        description: `Consultation with ${fresh.doctorName}`,
        prefill: user ? { name: user.name ?? undefined, contact: user.mobile, email: user.email ?? undefined } : undefined,
      });
      if (outcome.kind === 'paid') {
        await onPaid(outcome.payment);
      } else if (outcome.kind === 'dismissed') {
        // Closing checkout proves nothing about payment, and a UPI payment can land after it closes.
        for (const wait of DISMISS_RECHECK_MS) {
          await load();
          if (!alive.current) return;
          await new Promise((r) => setTimeout(r, wait));
        }
        await load();
      } else if (outcome.kind === 'failed') {
        if (alive.current) setPayNote(outcome.message);
        await load();
      } else if (alive.current) {
        setPayNote('We could not open the payment window. Check your connection and try again.');
      }
    } finally {
      release(lockId);
      if (alive.current) setOpening(false);
    }
  }, [booking, opening, id, load, confirmStartedAt, onPaid, user]);

  return {
    booking, loading, error, decision, secondsLeft, announcement, payNote, opening, paidHere: confirmStartedAt !== null, refetch: load, pay,
    verifyOutcome: hint,
    /** A payment opened here in the last 10 minutes may still land; ask before paying again. */
    payStillLanding,
    minutesSinceCheckout: checkoutOpenedAt === null ? null : Math.max(0, Math.round((serverNow(now) - checkoutOpenedAt) / 60_000)),
  };
}
