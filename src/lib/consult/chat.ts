// Ported from docnowtesting/client/src/lib/consult/chat.ts (P9 in-call chat).
/** In-call chat: the shared shapes, the merge rule for polled pages, and the Hindi/English copy. */

export type ChatRole = 'DOCTOR' | 'PATIENT' | 'CARETAKER';

export interface ChatMessage {
    id: string;
    seq: number;
    from: ChatRole;
    name: string;
    mine: boolean;
    body: string;
    sentAt: string;
}

export interface ChatThread {
    /** False once the call is over: the thread is then read-only. */
    open: boolean;
    maxChars: number;
    /** The page was full: read again from the last seq for the rest. */
    hasMore: boolean;
    messages: ChatMessage[];
}

/** One side's way to reach its chat routes (patient, doctor or the family link). */
export interface ChatApi {
    read: (after: number) => Promise<ChatThread>;
    send: (body: string, clientId: string) => Promise<ChatMessage>;
}

/** How often an open chat is read again. */
export const CHAT_POLL_MS = 3_000;

/** Statuses where a chat can exist: from the first join on (the transcript stays after the visit). */
export const CHAT_STATUSES = ['WAITING', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW_PATIENT', 'NO_SHOW_DOCTOR', 'REFUNDED'];
/** Statuses where the chat is live (polled); otherwise it is read once as the record. */
export const LIVE_CHAT_STATUSES = ['WAITING', 'IN_PROGRESS'];

/**
 * Adds a polled page to what is shown. Reads overlap the last few seconds on purpose (a late
 * commit can carry a lower seq), so ids already present are skipped; the result is in seq order.
 */
export function mergeMessages(shown: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    if (incoming.length === 0) return shown;
    const seen = new Set(shown.map((m) => m.id));
    const fresh = incoming.filter((m) => !seen.has(m.id));
    if (fresh.length === 0) return shown;
    return [...shown, ...fresh].sort((a, b) => a.seq - b.seq);
}

/** The highest seq shown: the next read asks for messages after it. */
export const lastSeq = (messages: ChatMessage[]) => messages.reduce((max, m) => Math.max(max, m.seq), 0);

/** Messages from the other side that `incoming` adds to `shown` (for the unread count on the chat button). */
export function newFromOthers(shown: ChatMessage[], incoming: ChatMessage[]): number {
    const seen = new Set(shown.map((m) => m.id));
    return new Set(incoming.filter((m) => !m.mine && !seen.has(m.id)).map((m) => m.id)).size;
}

/** The server's client-id rule: 8–64 of [A-Za-z0-9_-]. The random id is passed in so tests never load native crypto. */
export function chatClientId(randomId: string): string {
    return `c_${randomId.replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 64);
}

export type ChatLanguage = 'en' | 'hi';

const COPY = {
    en: {
        title: 'Chat',
        empty: 'No messages yet. You can type here during the call.',
        placeholder: 'Type a message',
        send: 'Send',
        sending: 'Sending…',
        failed: 'Not sent.',
        retry: 'Try again',
        closed: 'This chat is closed. You can still read it.',
        loadError: 'Could not load the chat.',
        you: 'You',
        left: (n: number) => `${n} characters left`,
        open: (unread: number) => (unread > 0 ? `Open chat, ${unread} new` : 'Open chat'),
        minimize: 'Minimize chat',
    },
    hi: {
        title: 'चैट',
        empty: 'अभी कोई संदेश नहीं। कॉल के दौरान आप यहाँ लिख सकते हैं।',
        placeholder: 'संदेश लिखें',
        send: 'भेजें',
        sending: 'भेजा जा रहा है…',
        failed: 'नहीं भेजा गया।',
        retry: 'फिर से भेजें',
        closed: 'यह चैट बंद हो गई है। आप इसे पढ़ सकते हैं।',
        loadError: 'चैट नहीं खुल सकी।',
        you: 'आप',
        left: (n: number) => `${n} अक्षर बाकी`,
        open: (unread: number) => (unread > 0 ? `चैट खोलें, ${unread} नए` : 'चैट खोलें'),
        minimize: 'चैट छोटा करें',
    },
} as const;

export type ChatCopy = (typeof COPY)[ChatLanguage];
export const chatCopy = (language: ChatLanguage = 'en'): ChatCopy => COPY[language];
