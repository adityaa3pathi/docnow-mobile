import type { User } from './auth';

/** What the account badge says. Never the raw role code. */
const ROLE_LABELS: Record<User['role'], string> = {
  USER: 'Patient',
  DOCTOR: 'Doctor',
  MANAGER: 'DocNow team',
  SUPER_ADMIN: 'DocNow team',
};

export function roleLabel(role?: string | null): string {
  return (role && ROLE_LABELS[role as User['role']]) || 'Verified user';
}

/** A server code such as PENDING_PAYMENT read as words ("Pending payment"), for codes with no label of their own. */
export function humanize(code: string): string {
  const words = code.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : code;
}
