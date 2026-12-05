/**
 * Which icon a saved address shows: its Home / Work / Other label, or a plain pin for an address
 * without one (every row saved before the label existed).
 */
export type AddressIconKind = 'pin' | 'home' | 'work' | 'other';

const BY_LABEL: Record<string, AddressIconKind> = { home: 'home', work: 'work', other: 'other' };

export function addressIconKind(address: object): AddressIconKind {
    const raw = (address as { label?: unknown }).label;
    const label = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return (label && BY_LABEL[label]) || 'pin';
}
