/** Health records (P7): the patient's vault, per-booking sharing and the doctor's view. Kept in step with the web client. */
import { formatIstDay } from './time';
import type { RecordSharing, SharedRecord } from './types';

/** Same cap as the server's attachment upload. */
export const MAX_RECORD_BYTES = 10 * 1024 * 1024;

const INLINE_IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
/** Photos the app can draw itself; anything else (PDF, HEIC) opens in the in-app browser. */
export const isInlineImage = (mimeType: string) => INLINE_IMAGES.includes(mimeType);

export const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Why the doctor can not see the whole record for this booking. */
export function closedMessage(r: Extract<SharedRecord, { shared: false }>): string {
  if (r.reason === 'NOT_SHARED') return 'The patient has not shared their full DocNow health record for this consultation. You can see what they attached above.';
  if (r.reason === 'ENDED') return `Access to this health record ended on ${formatIstDay(r.until)}.`;
  return 'The health record opens once the consultation is paid, and closes if it is cancelled.';
}

/** Consent versions whose wording names vitals (the server's VITALS_SHARE_VERSIONS). */
const VITALS_VERSIONS = ['record-share-v2'];

/** The line under the title of the booking page's sharing card. A v1 consent never covered vitals. */
export function sharingStatus(s: RecordSharing, doctorName: string, patientName: string, now: number = Date.now()): string {
  const dr = doctorName.startsWith('Dr') ? doctorName : `Dr. ${doctorName}`;
  if (!s.shared) return `${dr} sees only the details on this booking.`;
  const what = VITALS_VERSIONS.includes(s.version) ? 'lab reports, past consultations, medical files and vitals' : 'lab reports, past consultations and medical files';
  if (sharingEnded(s, now)) return `${dr} could see ${patientName}'s DocNow ${what} until ${formatIstDay(s.until)}. That access has ended.`;
  return `${dr} can see ${patientName}'s DocNow ${what} until ${formatIstDay(s.until)}.`;
}

/**
 * Sharing was on but its window has passed. The server already stops the doctor's access then (it
 * still reports shared: true), so the card must not offer "Stop sharing" for it.
 */
export function sharingEnded(s: RecordSharing, now: number = Date.now()): boolean {
  const until = Date.parse(s.until);
  return s.shared && Number.isFinite(until) && until <= now;
}

/** The card shows while sharing is on (so it can be switched off) or can still be switched on. */
export const showSharingCard = (s: RecordSharing | undefined): s is RecordSharing => !!s && (s.shared || s.canShare);

/** Doctor → Patients: "next" for a booking still to come, else "last". */
export function visitLine(p: { visits: number; lastVisitAt: string }, now: number): string {
  const when = Date.parse(p.lastVisitAt) > now ? 'next' : 'last';
  return `${p.visits} ${p.visits === 1 ? 'booking' : 'bookings'} · ${when} ${formatIstDay(p.lastVisitAt)}`;
}

/** A vault upload's name: the photo's own, else a numbered one. */
export function pickedName(fileName: string | null | undefined, mimeType: string, n: number): string {
  if (fileName) return fileName;
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : mimeType === 'image/heic' ? 'heic' : 'jpg';
  return `medical-record-${n}.${ext}`;
}

/**
 * Records → Consultations: upcoming visits first, the soonest at the top, then past visits with the
 * latest first.
 */
export function recordsOrder<T extends { startsAt: string }>(list: readonly T[], now: number = Date.now()): T[] {
  const at = (b: T) => Date.parse(b.startsAt) || 0;
  const upcoming = list.filter((b) => at(b) >= now).sort((a, b) => at(a) - at(b));
  const past = list.filter((b) => at(b) < now).sort((a, b) => at(b) - at(a));
  return [...upcoming, ...past];
}
