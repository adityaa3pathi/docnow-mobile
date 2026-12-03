import { DoctorHome } from '@/components/doctor/doctor-home';
import { gated } from '@/components/feature-gate';

// Named practice, not doctor, so it does not share the /doctor path with the doctor stack.
function PracticeTab() {
  return <DoctorHome />;
}

export default gated('consult', PracticeTab);
