/**
 * Which icon a saved address card shows. Every address is a plain pin until S3 adds the
 * Home / Work / Other label to the server; then this maps the label and the cards follow.
 */
export type AddressIconKind = 'pin' | 'home' | 'work' | 'other';

const BY_LABEL: Record<string, AddressIconKind> = { home: 'home', work: 'work', other: 'other' };

export function addressIconKind(address: object): AddressIconKind {
    const raw = (address as { label?: unknown }).label;
    const label = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return (label && BY_LABEL[label]) || 'pin';
}
