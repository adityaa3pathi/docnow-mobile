// Copied from docnowtesting/client/src/lib/consult/changes.ts
/** Pure helpers for doctor changes that wait for super-admin approval (new hours, profile text). */
import { windowsToForm } from './availability';
import { WEEKDAYS } from './time';
import type { AvailabilityWindow, DoctorChangeKind, DoctorChangeRequest, HoursChange, ProfileChange } from './types';

/** The change of this kind still waiting for approval, if any. */
export function pendingChange(changes: DoctorChangeRequest[] | undefined, kind: DoctorChangeKind): DoctorChangeRequest | null {
    return changes?.find((c) => c.kind === kind && c.status === 'PENDING') ?? null;
}

/** The newest decided change of this kind, unless a newer one is waiting or was taken back. */
export function lastDecision(changes: DoctorChangeRequest[] | undefined, kind: DoctorChangeKind): DoctorChangeRequest | null {
    const newest = changes?.find((c) => c.kind === kind);
    return newest && (newest.status === 'APPROVED' || newest.status === 'REJECTED') ? newest : null;
}

/**
 * The doctor's list after sending a change: the new pending request goes first and replaces the old
 * pending one of its kind. `request` null means nothing is waiting any more (taken back, or it matched
 * the live values): the old pending one is kept as withdrawn, so an older rejection is not news again.
 */
export function withChange(changes: DoctorChangeRequest[] | undefined, kind: DoctorChangeKind, request: DoctorChangeRequest | null): DoctorChangeRequest[] {
    const list = changes ?? [];
    const isPending = (c: DoctorChangeRequest) => c.kind === kind && c.status === 'PENDING';
    if (request) return [request, ...list.filter((c) => !isPending(c))];
    return list.map((c) => (isPending(c) ? { ...c, status: 'WITHDRAWN' as const } : c));
}

export function dayHoursText(windows: AvailabilityWindow[], day: number): string {
    const ranges = windowsToForm(windows)[day] ?? [];
    return ranges.length ? ranges.map((r) => `${r.start} to ${r.end}`).join(', ') : 'Not available';
}

export interface DiffRow {
    label: string;
    before: string;
    after: string;
    changed: boolean;
}

const row = (label: string, before: string, after: string): DiffRow => ({ label, before, after, changed: before !== after });

/** Slot length, then one row per weekday, Monday first. */
export function hoursDiff(before: HoursChange, after: HoursChange): DiffRow[] {
    const days = [1, 2, 3, 4, 5, 6, 0].map((d) => row(WEEKDAYS[d], dayHoursText(before.windows, d), dayHoursText(after.windows, d)));
    return [row('Appointment length', `${before.slotMinutes} minutes`, `${after.slotMinutes} minutes`), ...days];
}

const PROFILE_ROWS: { key: keyof ProfileChange; label: string; text: (v: ProfileChange) => string }[] = [
    { key: 'bio', label: 'About you', text: (v) => v.bio?.trim() || 'Not written yet' },
    { key: 'languages', label: 'Languages', text: (v) => (v.languages?.length ? v.languages.join(', ') : 'None') },
    { key: 'experienceYears', label: 'Experience', text: (v) => `${v.experienceYears ?? 0} years` },
];

/** Only the fields the request changes. */
export function profileDiff(before: ProfileChange, after: ProfileChange): DiffRow[] {
    return PROFILE_ROWS.filter((r) => after[r.key] !== undefined).map((r) => row(r.label, r.text(before), r.text(after)));
}

export function changeDiff(kind: DoctorChangeKind, before: HoursChange | ProfileChange, after: HoursChange | ProfileChange): DiffRow[] {
    return kind === 'AVAILABILITY' ? hoursDiff(before as HoursChange, after as HoursChange) : profileDiff(before as ProfileChange, after as ProfileChange);
}

/**
 * Identifies the change a form was opened on. The screens remount their form when it changes (sent,
 * taken back, or decided by an admin on another device), so the form never edits a stale version.
 */
export function editorKey(changes: DoctorChangeRequest[] | undefined, kind: DoctorChangeKind): string {
    return pendingChange(changes, kind)?.id ?? 'live';
}

export type SendOutcome = 'sent' | 'withdrawn' | 'unchanged';

/**
 * What a send did. The server answers null both when the values match the live ones and when that
 * also cancelled a change that was waiting, so the screen needs to know if one was waiting before.
 */
export function sendOutcome(hadPending: boolean, request: DoctorChangeRequest | null): SendOutcome {
    if (request) return 'sent';
    return hadPending ? 'withdrawn' : 'unchanged';
}

/** A message about the last send, kept only while the form still shows that version. */
export type SendNews = { outcome: SendOutcome; key: string } | null;

/** What the hours form should start from: the change still waiting (what the doctor last asked for), else the live hours. */
export function hoursToEdit(me: { availability: AvailabilityWindow[]; slotMinutes: number; changeRequests?: DoctorChangeRequest[] }): HoursChange {
    const pending = pendingChange(me.changeRequests, 'AVAILABILITY')?.payload as HoursChange | undefined;
    return pending ?? { windows: me.availability, slotMinutes: me.slotMinutes };
}

export interface ProfileForm {
    bio: string;
    languages: string;
    experienceYears: string;
}

/** The profile form's starting values: the live profile with any waiting change laid over it. */
export function profileToEdit(me: { bio: string | null; languages: string[]; experienceYears: number; changeRequests?: DoctorChangeRequest[] }): ProfileForm {
    const wanted = { bio: me.bio, languages: me.languages, experienceYears: me.experienceYears, ...(pendingChange(me.changeRequests, 'PROFILE')?.payload as ProfileChange | undefined) };
    return { bio: wanted.bio ?? '', languages: (wanted.languages ?? []).join(', '), experienceYears: String(wanted.experienceYears ?? 0) };
}

/** Checks the doctor's profile form and turns it into the request body, or returns plain-words errors. */
export function validateProfileForm(form: ProfileForm):
    | { ok: true; value: { bio: string; languages: string[]; experienceYears: number } }
    | { ok: false; errors: Partial<Record<keyof ProfileForm, string>> } {
    const errors: Partial<Record<keyof ProfileForm, string>> = {};
    const languages = [...new Set(form.languages.split(',').map((l) => l.trim()).filter(Boolean))];
    if (languages.length === 0) errors.languages = 'Add at least one language.';
    else if (languages.some((l) => l.length < 2)) errors.languages = 'Write each language in full, for example Hindi.';
    const years = Number(form.experienceYears);
    if (form.experienceYears.trim() === '' || !Number.isInteger(years) || years < 0 || years > 70) errors.experienceYears = 'Enter whole years, from 0 to 70.';
    if (form.bio.trim().length > 1000) errors.bio = 'Keep it to 1000 characters or fewer.';
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, value: { bio: form.bio.trim(), languages, experienceYears: years } };
}
