import { router } from 'expo-router';
import { useEffect } from 'react';

import { useAuth } from '@/lib/auth';
import { clearDoctorSignup, doctorSignupDue } from '@/lib/doctor-signup';

/** Right after a "Join as a doctor" sign-up: opens the doctor application form once. */
export function DoctorSignupRedirect() {
  const { user } = useAuth();

  // Mounted once per signed-in user (keyed in ConsultAppWide).
  useEffect(() => {
    let alive = true;
    void doctorSignupDue(user?.mobile).then(async (due) => {
      if (!alive || !due) return;
      await clearDoctorSignup();
      // Lands over Home, so back from the form goes to the app.
      if (alive) router.push('/doctor/apply');
    });
    return () => {
      alive = false;
    };
  }, [user?.mobile]);

  return null;
}
