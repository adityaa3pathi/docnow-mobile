/**
 * The `docnow://` deep-link contract shared by push notifications, SMS/WhatsApp links and the OS.
 * Pure on purpose: `+native-intent` runs before the app mounts, so nothing here may touch native modules.
 *
 *   docnow://consult/room/<consultationId>         patient enters the video room
 *   docnow://doctor/consultations/<consultationId> doctor opens the consultation workspace
 *   docnow://records/prescription/<consultationId> patient opens the issued prescription
 *   docnow://records/report/<reportId>             patient opens a lab report
 *   docnow://consult/guest/<guestToken>            family member joins without signing in
 *   docnow://consult/review/<consultationId>       patient rates the doctor after the visit
 *   docnow://consult/follow-up/<consultationId>    patient books the follow-up the doctor asked for (P12)
 *   docnow://consult/medicines/<consultationId>    medicine and refill reminders: the booking's reminder card (P12)
 *   https://docnow.in/call/<guestToken>            same, as a universal / app link
 *   docnow://consult/now                           patient's "Consult a Doc now" request (a Doc accepted)
 *   docnow://consult                               the Consult tab (e.g. no Doc was free)
 *   docnow://doctor                                doctor home (an instant consult is ringing)
 *
 * Campaign links (P14; the server's allow-list in campaigns.config.ts):
 *   docnow://home                                  Home tab
 *   docnow://tests                                 Lab tests catalog
 *   docnow://tests/<partnerCode>                   one test or profile
 *   docnow://packages/<partnerCode>                one health package (same detail screen)
 *   docnow://wallet                                Profile › Wallet
 *   docnow://offers                                the offers page (promo codes on sale now)
 * A campaign push whose link this app version doesn't know opens Home (see `pushTarget`).
 */
export const DEEP_LINK_SCHEME = 'docnow';

export type DeepLinkTarget =
    | { kind: 'consult-room'; id: string }
    | { kind: 'consult-review'; id: string }
    | { kind: 'follow-up'; id: string }
    | { kind: 'medicines'; id: string }
    | { kind: 'doctor-consultation'; id: string }
    | { kind: 'prescription'; id: string }
    | { kind: 'report'; id: string }
    | { kind: 'guest-call'; id: string }
    // Catalog items by partner code (P14 campaigns).
    | { kind: 'test'; id: string }
    | { kind: 'package'; id: string }
    // Pages without an id (P10 instant-consult pushes).
    | { kind: 'consult-now' }
    | { kind: 'consult-home' }
    | { kind: 'doctor-home' }
    // P14 campaign pages.
    | { kind: 'home' }
    | { kind: 'tests-home' }
    | { kind: 'wallet' }
    | { kind: 'offers' };

type IdKind = Extract<DeepLinkTarget, { id: string }>['kind'];
type PlainKind = Exclude<DeepLinkTarget['kind'], IdKind>;

const PLAIN: { path: readonly string[]; kind: PlainKind }[] = [
    { path: ['consult', 'now'], kind: 'consult-now' },
    { path: ['consult'], kind: 'consult-home' },
    { path: ['doctor'], kind: 'doctor-home' },
    { path: ['home'], kind: 'home' },
    { path: ['tests'], kind: 'tests-home' },
    { path: ['wallet'], kind: 'wallet' },
    { path: ['offers'], kind: 'offers' },
];

// Consultation ids are UUIDs; the looser pattern still refuses slashes, dots and encoded characters.
const ID = /^[A-Za-z0-9-]{1,64}$/;
/** Catalog partner codes look like `profile_16` or `1234` (the server's link rule). */
const CODE = /^[A-Za-z0-9_-]{1,60}$/;
/** Screens under /tests that a code must never land on (a push must not open checkout). */
const RESERVED_CODES = new Set(['explore', 'checkout', 'bookings', 'confirmation']);

const ROUTES: { prefix: readonly string[]; kind: IdKind }[] = [
    { prefix: ['consult', 'room'], kind: 'consult-room' },
    { prefix: ['consult', 'review'], kind: 'consult-review' },
    { prefix: ['consult', 'follow-up'], kind: 'follow-up' },
    { prefix: ['consult', 'medicines'], kind: 'medicines' },
    { prefix: ['doctor', 'consultations'], kind: 'doctor-consultation' },
    { prefix: ['records', 'prescription'], kind: 'prescription' },
    { prefix: ['records', 'report'], kind: 'report' },
    { prefix: ['consult', 'guest'], kind: 'guest-call' },
    { prefix: ['call'], kind: 'guest-call' },
    { prefix: ['tests'], kind: 'test' },
    { prefix: ['packages'], kind: 'package' },
];

/** Our own web origin: universal / app links on it open in the app when installed. */
const APP_LINK_ORIGIN = /^https?:\/\/(www\.)?docnow\.in(?=\/|$)/i;

/** Strips scheme, host-less slashes, Expo Go's `/--/` prefix, query and hash, leaving `a/b/c`. */
function pathOf(url: string): string {
    let rest = url.trim();
    const expoGo = rest.indexOf('/--/');
    if (expoGo !== -1) rest = rest.slice(expoGo + 4);
    else rest = rest.replace(APP_LINK_ORIGIN, '').replace(new RegExp(`^${DEEP_LINK_SCHEME}:`, 'i'), '');
    rest = rest.split(/[?#]/, 1)[0] ?? '';
    return rest.replace(/^\/+/, '').replace(/\/+$/, '');
}

/** True for links into the lab checkout steps, which only the app's own flow may open. */
export function isPurchaseStep(url: string): boolean {
    const parts = pathOf(url).toLowerCase().split('/');
    return parts[0] === 'tests' && (parts[1] === 'checkout' || parts[1] === 'confirmation');
}

/** Returns the screen a link points at, or null for anything outside the contract. */
export function parseDeepLink(url: string | null | undefined): DeepLinkTarget | null {
    if (!url) return null;
    // Other schemes (https, exp, payment apps) are not ours to route; Expo Go links carry `/--/`.
    const u = url.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !u.toLowerCase().startsWith(`${DEEP_LINK_SCHEME}:`) && !u.includes('/--/') && !APP_LINK_ORIGIN.test(u)) {
        return null;
    }
    const parts = pathOf(url).split('/');
    for (const page of PLAIN) {
        if (parts.length === page.path.length && page.path.every((p, i) => parts[i]?.toLowerCase() === p)) return { kind: page.kind };
    }
    for (const route of ROUTES) {
        if (parts.length !== route.prefix.length + 1) continue;
        if (!route.prefix.every((p, i) => parts[i]?.toLowerCase() === p)) continue;
        const id = parts[route.prefix.length] ?? '';
        if (route.kind === 'test' || route.kind === 'package') {
            return CODE.test(id) && !RESERVED_CODES.has(id.toLowerCase()) ? { kind: route.kind, id } : null;
        }
        return ID.test(id) ? { kind: route.kind, id } : null;
    }
    return null;
}

/** The in-app path a target opens. The room link lands on the booking page, which joins by itself. */
export function deepLinkPath(target: DeepLinkTarget): string {
    switch (target.kind) {
        case 'consult-room':
            return `/consult/booking/${target.id}?join=1`;
        case 'consult-review':
            return `/consult/booking/${target.id}?review=1`;
        case 'follow-up':
            return `/consult/booking/${target.id}?followup=1`;
        case 'medicines':
            return `/consult/booking/${target.id}?medicines=1`;
        case 'doctor-consultation':
            return `/doctor/consultations/${target.id}`;
        case 'prescription':
            return `/consult/prescription/${target.id}`;
        case 'report':
            return `/records/report/${target.id}`;
        case 'guest-call':
            return `/call/${target.id}`;
        case 'consult-now':
            return '/consult/now';
        case 'consult-home':
            return '/doctors';
        case 'doctor-home':
            return '/doctor';
        case 'test':
        case 'package':
            return `/tests/${target.id}`;
        case 'home':
            return '/';
        case 'tests-home':
            // The tests catalog: the Cart tab sits at /tests now, and a campaign means browsing.
            return '/tests/explore?segment=tests';
        case 'wallet':
            return '/account/wallet';
        case 'offers':
            return '/account/offers';
    }
}

/** The public link for a target, for the server or share sheets to send. */
export function deepLinkUrl(target: DeepLinkTarget): string {
    if (target.kind === 'consult-now') return `${DEEP_LINK_SCHEME}://consult/now`;
    if (target.kind === 'consult-home') return `${DEEP_LINK_SCHEME}://consult`;
    if (target.kind === 'doctor-home') return `${DEEP_LINK_SCHEME}://doctor`;
    if (target.kind === 'home') return `${DEEP_LINK_SCHEME}://home`;
    if (target.kind === 'tests-home') return `${DEEP_LINK_SCHEME}://tests`;
    if (target.kind === 'wallet') return `${DEEP_LINK_SCHEME}://wallet`;
    if (target.kind === 'offers') return `${DEEP_LINK_SCHEME}://offers`;
    const segment = {
        'consult-room': 'consult/room',
        'consult-review': 'consult/review',
        'follow-up': 'consult/follow-up',
        medicines: 'consult/medicines',
        'doctor-consultation': 'doctor/consultations',
        prescription: 'records/prescription',
        report: 'records/report',
        'guest-call': 'consult/guest',
        test: 'tests',
        package: 'packages',
    }[target.kind];
    return `${DEEP_LINK_SCHEME}://${segment}/${target.id}`;
}

/** Reads the link out of a push payload: `{ url: 'docnow://…' }`. Anything else is ignored. */
export function targetFromNotificationData(data: unknown): DeepLinkTarget | null {
    if (!data || typeof data !== 'object') return null;
    const url = (data as { url?: unknown }).url;
    return typeof url === 'string' ? parseDeepLink(url) : null;
}

/**
 * The screen a tapped push opens. A campaign push whose link this app version doesn't know (say,
 * one added after this release) opens Home instead of doing nothing.
 */
export function pushTarget(data: unknown): DeepLinkTarget | null {
    const target = targetFromNotificationData(data);
    if (target) return target;
    // Only campaign pushes fall back: a consult or doctor push with an odd link must not send a
    // doctor to the patient Home tab.
    if (!data || typeof data !== 'object' || (data as { kind?: unknown }).kind !== 'campaign') return null;
    const url = (data as { url?: unknown }).url;
    return typeof url === 'string' && url.trim() ? { kind: 'home' } : null;
}
