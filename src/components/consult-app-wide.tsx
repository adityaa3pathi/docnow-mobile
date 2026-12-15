import type { ReactNode } from 'react';

import { DoctorSignupRedirect } from '@/components/doctor/doctor-signup-redirect';
import { InstantDeskProvider } from '@/components/doctor/instant-desk';
import { AllergyPrompt } from '@/components/health/allergy-prompt';
import { useResumeBooking } from '@/hooks/use-resume-booking';
import { useConsultOn } from '@/lib/features';

function ResumeBooking() {
  useResumeBooking();
  return null;
}

/**
 * The consult pieces that run over every screen: resuming an unpaid booking, the post-sign-up
 * allergy question, and the instant desk
 * for approved GPs (check-ins and the ring sheet). Consult is dark-launched: while it is off for
 * this person its APIs 404, so neither runs (no 404 polling). The desk provider always wraps the
 * navigator, never with a key, so switching the flag doesn't remount navigation.
 */
export function ConsultAppWide({ userId, children }: { userId: string | null; children: ReactNode }) {
  const on = useConsultOn();
  return (
    <>
      {userId && on ? <ResumeBooking /> : null}
      {/* After sign-up: "Any allergies?" (for doctors). Stays due until consult is on for them. */}
      {userId && on ? <AllergyPrompt key={userId} /> : null}
      {/* After a "Join as a doctor" sign-up: the doctor application form, once. */}
      {userId && on ? <DoctorSignupRedirect key={userId} /> : null}
      <InstantDeskProvider userId={on ? userId : null}>{children}</InstantDeskProvider>
    </>
  );
}
