import { describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { consult, doctor, errorStatus, errorText, friendlyError } from './api';

vi.mock('expo-secure-store', () => ({
    getItemAsync: vi.fn(),
    setItemAsync: vi.fn(),
    deleteItemAsync: vi.fn(),
}));

describe('errorStatus', () => {
    it('extracts status code from axios error', () => {
        const error = { isAxiosError: true, response: { status: 404 } };
        expect(errorStatus(error)).toBe(404);
    });

    it('returns undefined for non-axios error', () => {
        expect(errorStatus(new Error('fail'))).toBeUndefined();
        expect(errorStatus(null)).toBeUndefined();
    });
});

describe('errorText', () => {
    it('extracts error string from response data', () => {
        const error = { isAxiosError: true, response: { data: { error: 'Doctor not found' } } };
        expect(errorText(error)).toBe('Doctor not found');
    });

    it('returns undefined if no error field in data', () => {
        const error = { isAxiosError: true, response: { data: {} } };
        expect(errorText(error)).toBeUndefined();
    });
});

describe('friendlyError', () => {
    it('returns custom message when server returns an error field', () => {
        const error = { isAxiosError: true, response: { data: { error: 'Slot has already expired' } } };
        expect(friendlyError(error)).toBe('Slot has already expired');
    });

    it('returns connection warning when axios error has no response', () => {
        const networkError = { isAxiosError: true, response: undefined };
        expect(friendlyError(networkError)).toBe('We could not reach the server. Check your connection and try again.');
    });

    it('falls back to default message when error is unexpected', () => {
        expect(friendlyError({})).toBe('Something went wrong. Please try again.');
        expect(friendlyError(null, 'Custom fallback')).toBe('Custom fallback');
    });
});

describe('health record consent', () => {
    it('sends the channel with every booking, and the version only when an old-style choice was made', async () => {
        const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
        await consult.createBooking({ slotId: 's1', patientId: 'p1', idempotencyKey: 'k', shareRecord: true });
        expect(post).toHaveBeenLastCalledWith('/api/consult/bookings', { slotId: 's1', patientId: 'p1', idempotencyKey: 'k', shareRecord: true, shareConsentVersion: 'record-share-v2', channel: 'app' });
        await consult.createBooking({ slotId: 's1', patientId: 'p1', idempotencyKey: 'k' });
        expect(post).toHaveBeenLastCalledWith('/api/consult/bookings', { slotId: 's1', patientId: 'p1', idempotencyKey: 'k', channel: 'app' });
        post.mockRestore();
    });

    it('switches sharing on a booking with the version shown', async () => {
        const put = vi.spyOn(api, 'put').mockResolvedValue({ data: {} });
        await consult.setRecordSharing('c1', false);
        expect(put).toHaveBeenCalledWith('/api/consult/bookings/c1/record-sharing', { share: false, consentVersion: 'record-share-v2', channel: 'app' });
        put.mockRestore();
    });
});

describe('in-call chat', () => {
    it('reads after a cursor and sends with a client id, on each side', async () => {
        const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { open: true, maxChars: 1000, hasMore: false, messages: [] } });
        const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
        await consult.chat('c1').read(4);
        expect(get).toHaveBeenLastCalledWith('/api/consult/bookings/c1/chat', { params: { after: 4 } });
        await doctor.chat('c1').send('Any fever?', 'c_abc12345');
        expect(post).toHaveBeenLastCalledWith('/api/doctor/me/consultations/c1/chat', { body: 'Any fever?', clientId: 'c_abc12345' });
        await consult.guestChat('a/b').read(0);
        expect(get).toHaveBeenLastCalledWith('/api/consult/guest/a%2Fb/chat', { params: { after: 0 } });
    });
});
