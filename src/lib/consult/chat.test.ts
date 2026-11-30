import { describe, expect, it } from 'vitest';

import { chatClientId, chatCopy, lastSeq, mergeMessages, newFromOthers, type ChatMessage } from './chat';

const msg = (seq: number, mine = true, id = `id-${seq}`): ChatMessage => ({ id, seq, from: mine ? 'PATIENT' : 'DOCTOR', name: 'P', mine, body: `m${seq}`, sentAt: '2026-11-24T10:00:00Z' });

describe('mergeMessages', () => {
    it('adds new messages in seq order and skips ids already shown (overlapping reads)', () => {
        const shown = [msg(1), msg(3)];
        const merged = mergeMessages(shown, [msg(3), msg(2), msg(4)]);
        expect(merged.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
    });

    it('keeps the same array when nothing is new, so React does not re-render', () => {
        const shown = [msg(1)];
        expect(mergeMessages(shown, [msg(1)])).toBe(shown);
        expect(mergeMessages(shown, [])).toBe(shown);
    });

    it('lastSeq is the cursor for the next read', () => {
        expect(lastSeq([])).toBe(0);
        expect(lastSeq([msg(5), msg(2)])).toBe(5);
    });
});

describe('newFromOthers', () => {
    it('counts only new messages from the other side', () => {
        const shown = [msg(1, false)];
        expect(newFromOthers(shown, [msg(1, false), msg(2, false), msg(3, true)])).toBe(1);
        expect(newFromOthers(shown, [msg(1, false)])).toBe(0);
    });
});

describe('chatClientId', () => {
    it('matches the server rule', () => {
        expect(chatClientId('3b241101-e2bb-4255-8caf-4136c566a962')).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
        expect(chatClientId('a'.repeat(100))).toHaveLength(64);
        expect(chatClientId('a b/c')).toBe('c_abc');
    });
});

describe('chatCopy', () => {
    it('has Hindi and English, and says how many are new', () => {
        expect(chatCopy('hi').send).toBe('भेजें');
        expect(chatCopy().open(0)).toBe('Open chat');
        expect(chatCopy().open(2)).toBe('Open chat, 2 new');
    });
});
