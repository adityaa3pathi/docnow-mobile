/** One typed call per consultation route, so screens never write raw URLs. */
import { isAxiosError } from 'axios';

import { api, errorMessage } from '@/lib/api';
import type { ChatApi, ChatMessage, ChatThread } from './chat';
import { CONSENT_VERSION, RECORD_SHARE_VERSION } from './consent';
import type { MedicineReminders, NotificationPreferences, ReminderTimes } from './medicineReminders';
import type { DoctorMonth } from './settlement';
import type {
    AvailabilityWindow, BookingView, CancelPreview, CancelResult, CartAddResult, ConsultNote, ConsultationStatus,
    ConsultAttachment, ConsultPromoQuote, CreateBookingInput, CreateBookingResponse, DoctorConsultationPage, GuestInfo, DoctorChangeRequest, DoctorConsultationRecord, DoctorGender, DoctorMe, DoctorProfileInput,
    DoctorPage, DoctorPatientDetail, DoctorReviewPage, OwnReview, ReviewPage, DoctorPatientSummary, DoctorPublicProfile, DoctorSummary, JoinResponse, LeaveEntry, NoteInput, PatientDocument,
    Prescription, PrescriptionInput, ReassignOption, RecordSharing, DoctorInstantState, InstantAvailability, InstantView, SharedItemKind, SharedItemLink, SharedRecord, Slot, Specialty, VerifyResponse,
    Medicine, MedicineSet,
} from './types';

export interface Person {
    id: string;
    name: string;
    relation: string;
    age: number;
    gender: string;
    // Family intake (older servers leave these out).
    /** The family member's own 10-digit mobile: they see the booking when they sign in with it. */
    phone?: string | null;
    preferredLanguage?: 'hi' | 'en';
    bloodGroup?: string | null;
    allergies?: string[];
    /** Set when the allergies were confirmed; with an empty list it means "no known allergies". */
    allergiesConfirmedAt?: string | null;
    chronicConditions?: string[];
    currentMedications?: string[];
    /** Set once the family member accepted bookings on their own phone. */
    linkedAt?: string | null;
    /** Set when the owner of `phone` said "this is not me". */
    linkDeclinedAt?: string | null;
}

export type PersonIntake = Pick<Person, 'phone' | 'preferredLanguage' | 'bloodGroup' | 'allergies' | 'chronicConditions' | 'currentMedications'> & {
    /** "No known allergies": the server stores an empty list and marks it confirmed. */
    noKnownAllergies?: true;
};

/** The server's own message when there is one, otherwise a plain fallback. */
export function friendlyError(e: unknown, fallback?: string): string {
    if (isAxiosError(e) && !e.response) return 'We could not reach the server. Check your connection and try again.';
    return errorMessage(e, fallback);
}

export function errorStatus(e: unknown): number | undefined {
    return isAxiosError(e) ? e.response?.status : undefined;
}

export function errorText(e: unknown): string | undefined {
    return isAxiosError(e) ? (e.response?.data as { error?: string } | undefined)?.error : undefined;
}

const get = <T>(url: string, config?: object) => api.get<T>(url, config).then((r) => r.data);
const put = <T>(url: string, body?: unknown) => api.put<T>(url, body).then((r) => r.data);
const post = <T>(url: string, body?: unknown) => api.post<T>(url, body).then((r) => r.data);
const patch = <T>(url: string, body?: unknown) => api.patch<T>(url, body).then((r) => r.data);

/** In-call chat routes have the same shape on every side; only the base path differs. */
function chatApi(path: string): ChatApi {
    return {
        read: (after) => get<ChatThread>(path, { params: { after } }),
        send: (body, clientId) => post<ChatMessage>(path, { body, clientId }),
    };
}

export const consult = {
    specialties: () => get<Specialty[]>('/api/consult/specialties'),
    doctors: (specialtyId?: string) => get<DoctorSummary[]>('/api/consult/doctors', { params: specialtyId ? { specialtyId } : undefined }),
    /** One filtered, sorted page of the list; build `query` with directoryQuery(). */
    directory: (query: Record<string, string | number>) => get<DoctorPage>('/api/consult/doctors', { params: query }),
    doctor: (id: string) => get<DoctorPublicProfile>(`/api/consult/doctors/${id}`),
    slots: (doctorId: string) => get<Slot[]>(`/api/consult/doctors/${doctorId}/slots`),
    /** What a promo code takes off this slot's fee. Nothing is used up. */
    checkPromo: (code: string, slotId: string) => post<ConsultPromoQuote>('/api/consult/promos/check', { code, slotId }),
    /** Codes this patient can use with this doctor now. */
    promos: (doctorId: string) => get<ConsultPromoQuote[]>('/api/consult/promos', { params: { doctorId } }),
    /** The channel goes with every booking, so the automatic share is logged as from the app. */
    createBooking: (body: CreateBookingInput) =>
        post<CreateBookingResponse>('/api/consult/bookings', {
            ...body,
            channel: 'app',
            ...(body.shareRecord !== undefined ? { shareConsentVersion: RECORD_SHARE_VERSION } : {}),
        }),
    /** "Let the doctor see my health record" on this booking, on or off. */
    setRecordSharing: (id: string, share: boolean) =>
        put<RecordSharing>(`/api/consult/bookings/${id}/record-sharing`, { share, consentVersion: RECORD_SHARE_VERSION, channel: 'app' }),
    bookings: () => get<BookingView[]>('/api/consult/bookings'),
    /** P12 S2: this prescription's reminder schedule and whether this person gets the reminders. */
    medicineReminders: (id: string) => get<MedicineReminders>(`/api/consult/bookings/${id}/medicine-reminders`),
    setMedicineReminders: (id: string, enabled: boolean) => put<MedicineReminders>(`/api/consult/bookings/${id}/medicine-reminders`, { enabled }),
    /** The person's reminder settings: the master switch and their dose times. */
    notificationPreferences: () => get<NotificationPreferences>('/api/consult/notification-preferences'),
    saveNotificationPreferences: (body: { medicineRemindersOn?: boolean; times?: Partial<ReminderTimes> }) =>
        put<NotificationPreferences>('/api/consult/notification-preferences', body),
    booking: (id: string) => get<BookingView>(`/api/consult/bookings/${id}`, { timeout: 10_000 }),
    verify: (id: string, body: { razorpay_order_id?: string; razorpay_payment_id: string; razorpay_signature: string }) =>
        post<VerifyResponse>(`/api/consult/bookings/${id}/verify`, body),
    cancelPreview: (id: string) => get<CancelPreview>(`/api/consult/bookings/${id}/cancel-preview`),
    cancel: (id: string, reason?: string) => post<CancelResult>(`/api/consult/bookings/${id}/cancel`, { reason }),
    /** Moves the booking to another free time of the same doctor, within its rules (P4). */
    changeTime: (id: string, newSlotId: string) => post<BookingView>(`/api/consult/bookings/${id}/change-time`, { newSlotId }),
    /** No `consent`: the server uses the consent given at sign-up (the account holder's own visit). */
    join: (id: string, consent?: true) =>
        post<JoinResponse>(`/api/consult/bookings/${id}/join`, consent ? { consent, consentVersion: CONSENT_VERSION, channel: 'app' } : {}),
    /** The call's text chat (booker, caregiver, or the accepted family member). */
    chat: (id: string): ChatApi => chatApi(`/api/consult/bookings/${id}/chat`),
    prescription: (id: string) => get<Prescription>(`/api/consult/bookings/${id}/prescription`),
    prescriptionPdfUrl: (id: string) => `${process.env.EXPO_PUBLIC_API_URL ?? ''}/api/consult/bookings/${id}/prescription.pdf`,
    /** A signed link that opens the PDF without sign-in headers (in-app browser, sharing). */
    prescriptionLink: (id: string) =>
        get<{ token: string; expiresInHours: number }>(`/api/consult/bookings/${id}/prescription/link`).then(
            (r) => `${process.env.EXPO_PUBLIC_API_URL ?? ''}/api/consult/prescriptions/public/${r.token}`,
        ),
    // Family member: "booked for you by …" — accept once per person, or say it is not them.
    acceptFamily: (patientId: string) => post<{ patientId: string; linked: boolean }>(`/api/consult/family/${patientId}/accept`),
    declineFamily: (patientId: string) => post<{ patientId: string; linked: boolean }>(`/api/consult/family/${patientId}/decline`),
    // Zero-login join (docnow.in/call/<token>): works signed in or not.
    guestInfo: (token: string) => get<GuestInfo>(`/api/consult/guest/${encodeURIComponent(token)}`),
    /** `consent` is the NMC teleconsultation checkbox; the server refuses the join without it. */
    guestJoin: (token: string, consent: true) =>
        post<JoinResponse>(`/api/consult/guest/${encodeURIComponent(token)}/join`, { consent, consentVersion: CONSENT_VERSION }),
    /** The family link's chat: works until 15 minutes after the slot (410 after that). */
    guestChat: (token: string): ChatApi => chatApi(`/api/consult/guest/${encodeURIComponent(token)}/chat`),
    /** Uploads one photo / PDF of an outside record; book with its id in `attachmentIds`. */
    uploadAttachment: (file: { uri: string; name: string; mimeType: string }) => {
        const form = new FormData();
        // React Native's FormData takes a file as { uri, name, type }.
        form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
        return api
            .post<ConsultAttachment>('/api/consult/attachments', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 })
            .then((r) => r.data);
    },
    removeAttachment: (id: string) => api.delete(`/api/consult/attachments/${id}`).then((r) => r.data),
    addTestsToCart: (id: string) => post<CartAddResult>(`/api/consult/bookings/${id}/recommended-tests/cart`),
    // Doctor running late: each answers 409 until the server sees the doctor 5+ minutes late.
    rescheduleSlots: (id: string) => get<Slot[]>(`/api/consult/bookings/${id}/reschedule-slots`),
    reschedule: (id: string, newSlotId: string) => post<BookingView>(`/api/consult/bookings/${id}/reschedule`, { newSlotId }),
    reassignOption: (id: string) =>
        get<{ option: ReassignOption | null }>(`/api/consult/bookings/${id}/reassign-option`).then((r) => r.option),
    reassign: (id: string, slotId: string) => post<BookingView>(`/api/consult/bookings/${id}/reassign`, { slotId }),
    // Reviews (P11).
    /** Rate the doctor: once, within 48 h of the end. */
    review: (id: string, body: ReviewBody) => post<OwnReview>(`/api/consult/bookings/${id}/review`, body),
    doctorReviews: (doctorId: string, page = 1) => get<ReviewPage>(`/api/consult/doctors/${doctorId}/reviews`, { params: { page } }),
    /** One review of DocNow per account, which its author can change. */
    myAppReview: () => get<{ review: OwnReview | null }>('/api/consult/app-review'),
    saveAppReview: (body: ReviewBody) => put<{ review: OwnReview }>('/api/consult/app-review', body),
};

/** Stars and optional words; build it with reviewBody() so empty text is left out. */
export interface ReviewBody {
    rating: number;
    text?: string;
}

/** Medical records vault, per person on the account (Profile → Medical records). */
export const records = {
    list: (patientId: string) => get<{ documents: PatientDocument[]; max: number }>(`/api/consult/records/${patientId}/documents`),
    upload: (patientId: string, file: { uri: string; name: string; mimeType: string }) => {
        const form = new FormData();
        // React Native's FormData takes a file as { uri, name, type }.
        form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
        return api
            .post<PatientDocument>(`/api/consult/records/${patientId}/documents`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 })
            .then((r) => r.data);
    },
    remove: (id: string) => api.delete<{ id: string; removed: boolean }>(`/api/consult/records/documents/${id}`).then((r) => r.data),
};

export interface PersonBody {
    name: string;
    relation: string;
    age: number;
    gender: string;
}

export const people = {
    list: () => get<Person[]>('/api/profile/patients'),
    ensureSelf: () => post<Person>('/api/profile/patients/ensure-self'),
    add: (body: { name: string; relation: string; age: number; gender: string }) =>
        post<{ patient: Person }>('/api/profile/patients', body).then((r) => r.patient),
    /** Saves the family intake (phone, language, health snapshot). */
    updateIntake: (id: string, body: PersonIntake) =>
        api.patch<{ patient: Person }>(`/api/profile/patients/${id}`, body).then((r) => r.data.patient),
    /** Health details (allergies, conditions, medicines, blood group); see lib/health.ts for the body. */
    saveHealth: (id: string, body: Record<string, unknown>) =>
        api.patch<{ patient: Person }>(`/api/profile/patients/${id}`, body).then((r) => r.data.patient),
    update: (id: string, body: PersonBody) =>
        put<{ patient: Person }>(`/api/profile/patients/${id}`, body).then((r) => r.patient),
    /** Refused with 409 while this person still has bookings, so the screen shows the server's reason. */
    remove: (id: string) => api.delete(`/api/profile/patients/${id}`).then(() => undefined),
};

/** Consult a Doc now (P10): the patient's side. Pushes are best effort; the screen polls. */
export const instant = {
    availability: () => get<InstantAvailability>('/api/consult/instant/availability'),
    active: () => get<{ request: InstantView | null }>('/api/consult/instant/active'),
    start: (body: { patientId: string; reason: string; shareRecord?: boolean }) => post<InstantView>('/api/consult/instant', body),
    poll: (id: string) => get<InstantView>(`/api/consult/instant/${id}`, { timeout: 10_000 }),
    cancel: (id: string) => post<InstantView>(`/api/consult/instant/${id}/cancel`),
};

export const doctor = {
    /** Saved medicine sets ("BP" = three medicines) for the prescription pad. */
    medicineSets: () => get<{ sets: MedicineSet[]; max: number }>('/api/doctor/me/medicine-sets'),
    saveMedicineSet: (body: { name: string; medicines: Medicine[] }) => post<MedicineSet>('/api/doctor/me/medicine-sets', body),
    deleteMedicineSet: (id: string) => api.delete<{ id: string; removed: boolean }>(`/api/doctor/me/medicine-sets/${id}`).then((r) => r.data),
    me: () => get<DoctorMe>('/api/doctor/me'),
    /** Their own visible reviews, read-only and anonymous. */
    reviews: (page = 1) => get<DoctorReviewPage>('/api/doctor/me/reviews', { params: { page } }),
    /** Their own IST month (P13): rows, totals, paid or not. DocNow's margin is never in it. */
    earnings: (month: string) => get<DoctorMonth>('/api/doctor/me/earnings', { params: { month } }),
    /** Instant consults: the online switch, the check-in (keeps the doctor online; how a ring arrives), answering a ring. */
    instantState: () => get<DoctorInstantState>('/api/doctor/me/instant'),
    setOnline: (online: boolean) => put<DoctorInstantState>('/api/doctor/me/instant/online', { online }),
    checkIn: () => api.post<DoctorInstantState>('/api/doctor/me/instant/check-in', undefined, { timeout: 10_000 }).then((r) => r.data),
    acceptInstant: (id: string) => post<DoctorInstantState>(`/api/doctor/me/instant/${id}/accept`),
    declineInstant: (id: string) => post<DoctorInstantState>(`/api/doctor/me/instant/${id}/decline`),
    register: (body: DoctorProfileInput) => post<DoctorMe>('/api/doctor/register', body),
    resubmit: (body: DoctorProfileInput) => post<DoctorMe>('/api/doctor/resubmit', body),
    /**
     * Gender applies at once. Bio, languages and experience wait for a super admin: `request` is the
     * pending change, or null when nothing differs from the live profile.
     */
    updateMe: (body: { gender?: DoctorGender; bio?: string; languages?: string[]; experienceYears?: number }) =>
        patch<{ doctor: DoctorMe; request: DoctorChangeRequest | null }>('/api/doctor/me', body),
    /** Multipart through the shared client, so the upload carries the same Bearer token and refresh. */
    uploadPhoto: (file: { uri: string; name: string; type: string }) => {
        const form = new FormData();
        form.append('photo', file as unknown as Blob);
        return api.post<{ photoUrl: string }>('/api/doctor/me/photo', form, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 30_000,
        }).then((r) => r.data);
    },
    /** New hours wait for a super admin; `request` is null when they match the live hours. */
    setAvailability: (windows: AvailabilityWindow[], slotMinutes?: number) =>
        put<{ request: DoctorChangeRequest | null }>('/api/doctor/me/availability', { windows, slotMinutes }),
    /** Takes back a change still waiting for approval. */
    withdrawChange: (id: string) => api.delete(`/api/doctor/me/changes/${id}`).then((r) => r.data),
    leave: () => get<LeaveEntry[]>('/api/doctor/me/leave'),
    addLeave: (body: { startsAt: string; endsAt: string; reason?: string }) =>
        post<{ leave: LeaveEntry; bookedConflicts: number }>('/api/doctor/me/leave', body),
    removeLeave: (id: string) => api.delete(`/api/doctor/me/leave/${id}`).then((r) => r.data),
    /** `filters`: `q` is part of the patient's name; `from` and `to` are IST days (YYYY-MM-DD), both included. */
    consultations: (scope: 'upcoming' | 'past', cursor?: string | null, filters: { q?: string; from?: string; to?: string } = {}) =>
        get<DoctorConsultationPage>('/api/doctor/me/consultations', { params: { scope, limit: 30, ...(cursor ? { cursor } : {}), ...filters } }),
    consultation: (id: string) => get<DoctorConsultationRecord>(`/api/doctor/me/consultations/${id}`, { timeout: 10_000 }),
    join: (id: string) => post<JoinResponse>(`/api/doctor/me/consultations/${id}/join`),
    chat: (id: string): ChatApi => chatApi(`/api/doctor/me/consultations/${id}/chat`),
    /** Moves IN_PROGRESS to COMPLETED and closes the video room for everyone. */
    end: (id: string) => post<{ status: ConsultationStatus }>(`/api/doctor/me/consultations/${id}/end`),
    /** Notes lock once a prescription is issued (409). */
    saveNotes: (id: string, body: NoteInput) => put<ConsultNote>(`/api/doctor/me/consultations/${id}/notes`, body),
    issuePrescription: (id: string, body: PrescriptionInput) =>
        post<Prescription>(`/api/doctor/me/consultations/${id}/prescription`, body),
    /** People this doctor saw or is booked to see, newest visit first; `q` is part of the name. */
    patients: (q?: string, page = 1) =>
        get<{ items: DoctorPatientSummary[]; nextPage: number | null }>('/api/doctor/me/patients', { params: { q: q?.trim() || undefined, page } }),
    /** This doctor's own visits with one patient. */
    patient: (id: string) => get<DoctorPatientDetail>(`/api/doctor/me/patients/${id}`),
    /** The patient's whole record, when they shared it for this booking. Every call is logged. */
    sharedRecord: (id: string) => get<SharedRecord>(`/api/doctor/me/consultations/${id}/record`),
    /** A short link to one file or report of the shared record; each open is logged. */
    openSharedItem: (id: string, kind: SharedItemKind, targetId: string) =>
        get<SharedItemLink>(`/api/doctor/me/consultations/${id}/record/${kind}/${targetId}`),
};

// ── Catalog (doctor's test-picker in the prescription builder) ───────────────

export interface CatalogTest {
  partnerCode: string;
  name: string;
}

/** Same cap as the server's prescription schema. */
export const MAX_TESTS = 10;
const TEST_TYPES = 'TEST,PROFILE';

/** Tests for the doctor's picker: a search, or the featured tests (else A to Z) for an empty box. */
export const catalog = {
  tests: async (search: string): Promise<CatalogTest[]> => {
    const get = (path: string, params: Record<string, string | number>) =>
      api.get<{ products?: CatalogTest[] }>(path, { params }).then((r) => r.data.products ?? []);
    if (search) return get('/api/catalog/products', { search, type: TEST_TYPES, limit: 20 });
    const featured = await get('/api/catalog/featured', { type: TEST_TYPES, limit: 12 });
    return featured.length ? featured : get('/api/catalog/products', { type: TEST_TYPES, limit: 20 });
  },
};

/** Adds or removes a test code, never going past MAX_TESTS. */
export function toggleTestCode(codes: string[], code: string): string[] {
  if (codes.includes(code)) return codes.filter((c) => c !== code);
  return codes.length >= MAX_TESTS ? codes : [...codes, code];
}
