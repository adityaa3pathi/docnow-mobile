import type { ReactNode } from 'react';

import { InstantDeskProvider } from '@/components/doctor/instant-desk';
import { useResumeBooking } from '@/hooks/use-resume-booking';
import { useConsultOn } from '@/lib/features';

function ResumeBooking() {
  useResumeBooking();
  return null;
}

/**
 * The consult pieces that run over every screen: resuming an unpaid booking, and the instant desk
 * for approved GPs (check-ins and the ring sheet). Consult is dark-launched: while it is off for
 * this person its APIs 404, so neither runs (no 404 polling). The desk provider always wraps the
 * navigator, never with a key, so switching the flag doesn't remount navigation.
 */
export function ConsultAppWide({ userId, children }: { userId: string | null; children: ReactNode }) {
  const on = useConsultOn();
  return (
    <>
      {userId && on ? <ResumeBooking /> : null}
      <InstantDeskProvider userId={on ? userId : null}>{children}</InstantDeskProvider>
    </>
  );
}
