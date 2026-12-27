/**
 * Rules for the doctor's prescription pad, kept apart from React so they can be tested.
 * The pad writes two server records: the consultation note (complaints, findings, diagnosis)
 * and the prescription itself (medicines, tests, advice). Limits mirror the server's zod schemas.
 */
import { USER_KEY_PREFIXES } from '@/lib/storage-keys';

import { followUpError, type FollowUpRange } from './followUp';
import type { ConsultRoomEvent, DoseTime, FoodTiming as ServerFoodTiming, Medicine, NoteInput, Prescription, PrescriptionInput, RecommendedTest } from './types';

export const COMPLAINT_PRESETS = ['Fever', 'Cough', 'Headache', 'Cold', 'Body ache', 'Sore throat', 'Acidity', 'Hypertension', 'Diabetes follow-up'] as const;
/** Name and strength apart, so the prescription (and later the reminders) can read each. */
export const MEDICINE_PRESETS: readonly { name: string; strength: string }[] = [
    { name: 'Paracetamol', strength: '650 mg' },
    { name: 'Amoxicillin', strength: '500 mg' },
    { name: 'Pantoprazole', strength: '40 mg' },
    { name: 'Cetirizine', strength: '10 mg' },
    { name: 'Azithromycin', strength: '500 mg' },
    { name: 'ORS sachet', strength: '' },
];
export const TEST_PRESETS = ['CBC', 'Thyroid Profile', 'Lipid Profile', 'HbA1c', 'Vitamin D', 'LFT'] as const;

export const DOSAGES = ['1-0-1', '1-0-0', '0-0-1', '1-1-1', 'SOS'] as const;
export const FOOD_TIMINGS = ['Before Food', 'After Food', 'With Food', 'Empty Stomach'] as const;
export const DURATIONS = ['3 Days', '5 Days', '7 Days', '14 Days'] as const;

export type Dosage = (typeof DOSAGES)[number];
export type FoodTiming = (typeof FOOD_TIMINGS)[number];

export const LIMITS = {
    medicines: 20,
    tests: 10,
    medicineName: 120,
    strength: 40,
    duration: 60,
    complaints: 2000,
    findings: 2000,
    diagnosis: 1000,
    advice: 2000,
    followUpNote: 300,
} as const;

export interface PadMedicine {
    id: string;
    name: string;
    /** e.g. "650 mg". Drafts saved before this field have none. */
    strength?: string;
    dosage: Dosage;
    timing: FoodTiming;
    /** A preset such as "5 Days", or the doctor's own text. */
    duration: string;
    /** An either/or salt with its own strength; the patient takes only one of the two. */
    alternative?: { name: string; strength: string };
}

export interface PadDraft {
    complaints: string[];
    findings: string;
    diagnosis: string;
    advice: string;
    medicines: PadMedicine[];
    tests: RecommendedTest[];
    /** P12: the follow-up day (IST, YYYY-MM-DD), '' for none, and what it is for. */
    followUpOn: string;
    followUpNote: string;
}

/** What the pad knows besides the draft: the server's allowed follow-up days, and the follow-up the server holds now. */
export interface PadContext {
    /** Without it (an older server) the pad neither shows nor sends a follow-up. */
    followUpRange?: FollowUpRange;
    /** The follow-up on the server right now (from the record, then from each successful notes save). */
    savedFollowUp?: { on: string | null; note: string | null };
}

/**
 * The follow-up fields to send: only what changed from the server's copy. An unchanged day is never
 * re-sent, so a day that has since passed does not block issuing; a day removed in the pad is cleared;
 * no day and none saved leaves an old "in N days" note alone.
 */
export function followUpFields(d: PadDraft, ctx: PadContext): Pick<NoteInput, 'followUpOn' | 'followUpNote'> {
    if (!ctx.followUpRange) return {};
    const savedOn = ctx.savedFollowUp?.on ?? '';
    const note = d.followUpNote.trim() || null;
    if (d.followUpOn === savedOn) {
        if (!d.followUpOn || note === (ctx.savedFollowUp?.note ?? null)) return {};
        return { followUpNote: note };
    }
    return d.followUpOn ? { followUpOn: d.followUpOn, followUpNote: note } : { followUpOn: null, followUpNote: null };
}

export const emptyDraft = (): PadDraft => ({ complaints: [], findings: '', diagnosis: '', advice: '', medicines: [], tests: [], followUpOn: '', followUpNote: '' });

/** The pad's dosage chips as the server's morning/afternoon/night times. */
const DOSE_TIMES_OF: Record<Dosage, DoseTime[]> = {
    '1-0-1': ['MORNING', 'NIGHT'],
    '1-0-0': ['MORNING'],
    '0-0-1': ['NIGHT'],
    '1-1-1': ['MORNING', 'AFTERNOON', 'NIGHT'],
    SOS: [],
};

const FOOD_OF: Record<FoodTiming, ServerFoodTiming> = {
    'Before Food': 'BEFORE_FOOD',
    'After Food': 'AFTER_FOOD',
    'With Food': 'WITH_FOOD',
    'Empty Stomach': 'EMPTY_STOMACH',
};

/** "5 Days" (or a typed "10 days") as a number; anything else ("1 Month", "Until review") stays text. */
export function durationDaysOf(text: string): number | null {
    const m = /^(\d{1,3})\s*days?$/i.exec(text.trim());
    if (!m) return null;
    const n = Number(m[1]);
    return n >= 1 && n <= 365 ? n : null;
}

export function isEmptyDraft(d: PadDraft): boolean {
    return !d.complaints.length && !d.findings.trim() && !d.diagnosis.trim() && !d.advice.trim() && !d.medicines.length && !d.tests.length && !d.followUpOn;
}

/** Adds a complaint once (case-insensitive), or removes it if it is already there. */
export function toggleComplaint(list: string[], complaint: string): string[] {
    const clean = complaint.trim();
    if (!clean) return list;
    const exists = list.some((c) => c.toLowerCase() === clean.toLowerCase());
    return exists ? list.filter((c) => c.toLowerCase() !== clean.toLowerCase()) : [...list, clean];
}

/** Adds a test once by catalog code, keeping the server's limit. Returns the same list if refused. */
export function addTest(list: RecommendedTest[], test: RecommendedTest): RecommendedTest[] {
    if (list.length >= LIMITS.tests || list.some((t) => t.code === test.code)) return list;
    return [...list, test];
}

/** Adds a new line item, or replaces the one with the same id (an edit). */
export function upsertMedicine(list: PadMedicine[], med: PadMedicine): PadMedicine[] {
    const i = list.findIndex((m) => m.id === med.id);
    if (i === -1) return [...list, med];
    return list.map((m) => (m.id === med.id ? med : m));
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Problems with one medicine line before it is added to the list. */
export function medicineError(med: Pick<PadMedicine, 'name' | 'duration' | 'strength' | 'alternative'>): string | null {
    if (!med.name.trim()) return 'Enter the medicine name.';
    if (med.name.trim().length > LIMITS.medicineName) return `Medicine name must be under ${LIMITS.medicineName} characters.`;
    if ((med.strength ?? '').trim().length > LIMITS.strength) return `Strength must be under ${LIMITS.strength} characters.`;
    if (med.alternative) {
        const { name, strength } = med.alternative;
        if (!name.trim()) return 'Name the "or" medicine, or remove it.';
        if (name.trim().length > LIMITS.medicineName) return `Medicine name must be under ${LIMITS.medicineName} characters.`;
        if (strength.trim().length > LIMITS.strength) return `Strength must be under ${LIMITS.strength} characters.`;
        if (sameText(name, med.name) && sameText(strength, med.strength ?? '')) return 'The "or" medicine must be different from the first one.';
    }
    if (!med.duration.trim()) return 'Choose how long it should be taken.';
    if (med.duration.trim().length > LIMITS.duration) return 'Duration is too long.';
    return null;
}

/**
 * Everything that stops the pad from being issued, in the order the doctor should fix it.
 * The pad needs a medicine or a diagnosis to be clinically meaningful; the server additionally
 * refuses a prescription with no medicine, test or advice, so a diagnosis alone is not enough.
 */
export function validatePad(d: PadDraft, ctx: PadContext = {}): string[] {
    const errors: string[] = [];
    const hasMedicine = d.medicines.length > 0;
    if (!hasMedicine && !d.diagnosis.trim()) errors.push('Add at least one medicine or a diagnosis.');
    else if (!hasMedicine && !d.tests.length && !d.advice.trim()) {
        errors.push('Add a medicine, a test or advice to go with the diagnosis.');
    }
    const bad = d.medicines.find((m) => medicineError(m));
    if (bad) errors.push(`${bad.name.trim() || 'A medicine'}: ${medicineError(bad)}`);
    if (d.medicines.length > LIMITS.medicines) errors.push(`Add at most ${LIMITS.medicines} medicines.`);
    if (d.tests.length > LIMITS.tests) errors.push(`Recommend at most ${LIMITS.tests} tests.`);
    const complaints = d.complaints.join(', ');
    if (complaints.length > LIMITS.complaints) errors.push('Chief complaints are too long.');
    if (d.findings.trim().length > LIMITS.findings) errors.push('Examination notes are too long.');
    if (d.diagnosis.trim().length > LIMITS.diagnosis) errors.push('Diagnosis is too long.');
    if (d.advice.trim().length > LIMITS.advice) errors.push('Advice is too long.');
    if (ctx.followUpRange) {
        // A day the server already holds is not re-sent, so it is not re-checked either.
        const followUp = d.followUpOn !== (ctx.savedFollowUp?.on ?? '') ? followUpError(d.followUpOn, ctx.followUpRange) : null;
        if (followUp) errors.push(followUp);
        if (d.followUpNote.trim().length > LIMITS.followUpNote) errors.push('The follow-up note is too long.');
    }
    return errors;
}

/**
 * A pad line in the server's structured shape: times of day, food timing and days as fields (what
 * medicine reminders are built from). SOS and durations that are not whole days stay as text.
 */
export function toMedicine(m: PadMedicine): Medicine {
    const days = durationDaysOf(m.duration);
    return {
        name: m.name.trim(),
        strength: (m.strength ?? '').trim(),
        dose: '',
        frequency: m.dosage === 'SOS' ? 'Only when needed (SOS)' : '',
        doseTimes: DOSE_TIMES_OF[m.dosage],
        foodTiming: FOOD_OF[m.timing],
        durationDays: days,
        duration: days ? '' : m.duration.trim(),
        instructions: '',
        ...(m.alternative ? { alternative: { name: m.alternative.name.trim(), strength: m.alternative.strength.trim() } } : {}),
    };
}

export interface IssuePayload {
    notes: NoteInput;
    prescription: PrescriptionInput;
}

/** The two request bodies, or the validation errors. Blank text fields are left out, not sent empty. */
export function buildIssuePayload(d: PadDraft, ctx: PadContext = {}): { ok: true; payload: IssuePayload } | { ok: false; errors: string[] } {
    const errors = validatePad(d, ctx);
    if (errors.length) return { ok: false, errors };
    const opt = (s: string) => (s.trim() ? s.trim() : undefined);
    const advice = opt(d.advice);
    return {
        ok: true,
        payload: {
            notes: {
                complaints: opt(d.complaints.join(', ')),
                findings: opt(d.findings),
                diagnosis: opt(d.diagnosis),
                advice,
                ...followUpFields(d, ctx),
            },
            prescription: {
                medicines: d.medicines.map(toMedicine),
                testCodes: d.tests.map((t) => t.code),
                ...(advice ? { advice } : {}),
            },
        },
    };
}

// ── Local draft (auto-save) ─────────────────────────────

const DRAFT_VERSION = 1;
/** A draft older than this is from a different visit in practice, so it is not restored. */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 3_600_000;

export const draftKey = (consultationId: string) => `${USER_KEY_PREFIXES.prescriptionDraft}${consultationId}`;

export function serializeDraft(d: PadDraft, now = Date.now()): string {
    return JSON.stringify({ v: DRAFT_VERSION, savedAt: now, draft: d });
}

const isStringArray = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');

/** Reads a stored draft back, refusing anything malformed, from another version, or stale. */
export function parseDraft(raw: string | null, now = Date.now()): PadDraft | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as { v?: unknown; savedAt?: unknown; draft?: Partial<PadDraft> };
        if (parsed.v !== DRAFT_VERSION || typeof parsed.savedAt !== 'number' || now - parsed.savedAt > DRAFT_MAX_AGE_MS) return null;
        const d = parsed.draft;
        if (!d || !isStringArray(d.complaints) || !Array.isArray(d.medicines) || !Array.isArray(d.tests)) return null;
        const medicines = d.medicines.filter(
            (m): m is PadMedicine =>
                !!m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.duration === 'string' &&
                (m.strength === undefined || typeof m.strength === 'string') &&
                (m.alternative === undefined || (typeof m.alternative?.name === 'string' && typeof m.alternative.strength === 'string')) &&
                (DOSAGES as readonly string[]).includes(m.dosage) && (FOOD_TIMINGS as readonly string[]).includes(m.timing),
        );
        const tests = d.tests.filter((t): t is RecommendedTest => !!t && typeof t.code === 'string' && typeof t.name === 'string');
        return {
            complaints: d.complaints,
            findings: typeof d.findings === 'string' ? d.findings : '',
            diagnosis: typeof d.diagnosis === 'string' ? d.diagnosis : '',
            advice: typeof d.advice === 'string' ? d.advice : '',
            medicines,
            tests,
            // Drafts saved before P12 have no follow-up.
            followUpOn: typeof d.followUpOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.followUpOn) ? d.followUpOn : '',
            followUpNote: typeof d.followUpNote === 'string' ? d.followUpNote : '',
        };
    } catch {
        return null;
    }
}

/** Seeds an empty pad from notes the doctor already saved on the server (e.g. from the web app). */
export function draftFromNote(
    note: { complaints: string | null; findings: string | null; diagnosis: string | null; advice: string | null; followUpOn?: string | null; followUpNote?: string | null } | null,
): PadDraft {
    const base = emptyDraft();
    if (!note) return base;
    return {
        ...base,
        complaints: (note.complaints ?? '').split(',').map((c) => c.trim()).filter(Boolean),
        findings: note.findings ?? '',
        diagnosis: note.diagnosis ?? '',
        advice: note.advice ?? '',
        followUpOn: note.followUpOn ?? '',
        followUpNote: note.followUpNote ?? '',
    };
}

// ── Issuing ─────────────────────────────────────────────

export interface IssueDeps {
    saveNotes: (consultationId: string, body: NoteInput) => Promise<unknown>;
    issue: (consultationId: string, body: PrescriptionInput) => Promise<Prescription>;
    /** Sends on the room's data channel while in a call. Best effort: the server broadcasts too. */
    publish?: (event: ConsultRoomEvent) => Promise<void>;
    /** Marks the consultation COMPLETED. Left out inside a live call, because ending closes the room. */
    complete?: (consultationId: string) => Promise<unknown>;
}

export type IssueOutcome =
    | { ok: false; errors: string[] }
    | { ok: true; prescription: Prescription; completed: boolean; completeError?: unknown };

/**
 * Saves the clinical notes, issues the prescription, tells the room, then completes the visit.
 * Notes go first because the server locks them once a prescription exists. A failure to save notes
 * or issue throws (nothing was issued); a failed broadcast or completion does not undo the issue.
 */
export async function issueFromPad(consultationId: string, draft: PadDraft, deps: IssueDeps, ctx: PadContext = {}): Promise<IssueOutcome> {
    const built = buildIssuePayload(draft, ctx);
    if (!built.ok) return built;
    const { notes, prescription } = built.payload;

    if (Object.values(notes).some((v) => v !== undefined)) await deps.saveNotes(consultationId, notes);
    const issued = await deps.issue(consultationId, prescription);

    await deps.publish?.({ v: 1, type: 'PRESCRIPTION_ISSUED', consultationId, prescriptionId: issued.id }).catch(() => {});

    if (!deps.complete) return { ok: true, prescription: issued, completed: false };
    try {
        await deps.complete(consultationId);
        return { ok: true, prescription: issued, completed: true };
    } catch (completeError) {
        return { ok: true, prescription: issued, completed: false, completeError };
    }
}

// ── Saved medicine sets ("BP" = three medicines), client 2026-12-15 ──

const DOSAGE_OF = new Map<string, Dosage>(Object.entries(DOSE_TIMES_OF).map(([d, times]) => [times.join(','), d as Dosage]));
const TIMING_OF = new Map<string, FoodTiming>(Object.entries(FOOD_OF).map(([t, server]) => [server, t as FoodTiming]));

/**
 * A saved medicine as a pad line. Sets saved on the website can carry what the pad can't show (a
 * dose like "2 tablets", instructions, a morning-and-afternoon pattern): those come in as the
 * nearest pad choice, and the doctor checks the line before issuing.
 */
export function fromMedicine(m: Medicine, id: string): PadMedicine {
    const sos = /sos|when needed/i.test(m.frequency ?? '');
    const dosage = sos ? 'SOS' : (DOSAGE_OF.get((m.doseTimes ?? []).join(',')) ?? '1-0-1');
    return {
        id,
        name: m.name,
        strength: m.strength ?? '',
        dosage,
        timing: (m.foodTiming && TIMING_OF.get(m.foodTiming)) || 'After Food',
        duration: m.durationDays ? `${m.durationDays} Days` : (m.duration ?? ''),
        ...(m.alternative ? { alternative: { name: m.alternative.name, strength: m.alternative.strength ?? '' } } : {}),
    };
}

/** Whether two medicines share a salt, counting both sides of an either/or, so a set never doubles one up. */
type Salts = { name: string; alternative?: { name: string } | null };
const sharesSalt = (a: Salts, b: Salts) =>
    [a.name, a.alternative?.name].some((x) => !!x && [b.name, b.alternative?.name].some((y) => !!y && sameText(x, y)));

/** Adds a set to the pad: a medicine already on it by name stays as written; the list stops at 20. */
export function addSetToPad(list: PadMedicine[], set: { medicines: Medicine[] }, newId: () => string) {
    const out = [...list];
    const skipped: string[] = [];
    let overLimit = 0;
    for (const m of set.medicines) {
        if (out.some((x) => sharesSalt(x, m))) skipped.push(m.name);
        else if (out.length >= LIMITS.medicines) overLimit++;
        else out.push(fromMedicine(m, newId()));
    }
    return { medicines: out, added: out.length - list.length, skipped, overLimit };
}
