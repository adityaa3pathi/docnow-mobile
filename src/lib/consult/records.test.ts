import { describe, expect, it } from 'vitest';

import { recordShareText, RECORD_SHARE_VERSION } from './consent';
import { closedMessage, isInlineImage, recordsOrder, pickedName, sharingEnded, sharingStatus, showSharingCard, sizeLabel, visitLine } from './records';
import type { RecordSharing } from './types';

/** Before the sample window ends (8 Dec), so these read as live sharing whatever today is. */
const BEFORE = Date.parse('2026-12-01T00:00:00Z');
const sharing = (over: Partial<RecordSharing> = {}): RecordSharing => ({
  shared: false, sharedAt: null, until: '2026-12-08T06:30:00.000Z', canShare: true, lastViewedAt: null, version: RECORD_SHARE_VERSION, ...over,
});

describe('health record sharing', () => {
  it('sends the v2 wording, which names vitals, for me or for a family member', () => {
    expect(RECORD_SHARE_VERSION).toBe('record-share-v2');
    expect(recordShareText('Rao')).toMatch(/^Let Dr\. Rao see my DocNow health record .*vitals: blood pressure, blood sugar and periods.* until 7 days after/);
    expect(recordShareText('Dr Rao', 'Meena')).toMatch(/^Let Dr Rao see Meena's DocNow health record/);
  });

  it('says what the doctor sees, and leaves vitals out of an older consent', () => {
    expect(sharingStatus(sharing(), 'Dr Rao', 'Asha', BEFORE)).toBe('Dr Rao sees only the details on this booking.');
    expect(sharingStatus(sharing({ shared: true }), 'Dr Rao', 'Asha', BEFORE)).toBe("Dr Rao can see Asha's DocNow lab reports, past consultations, medical files and vitals until Tue, 8 Dec.");
    expect(sharingStatus(sharing({ shared: true, version: 'record-share-v1' }), 'Dr Rao', 'Asha', BEFORE)).not.toContain('vitals');
    // The booking gives the bare name.
    expect(sharingStatus(sharing(), 'Rao', 'Asha', BEFORE)).toBe('Dr. Rao sees only the details on this booking.');
  });

  it('says when sharing that was on has ended, instead of offering to stop it', () => {
    const after = Date.parse('2026-12-09T00:00:00Z');
    expect(sharingEnded(sharing({ shared: true }), BEFORE)).toBe(false);
    expect(sharingEnded(sharing({ shared: true }), after)).toBe(true);
    expect(sharingEnded(sharing({ shared: false }), after)).toBe(false);
    expect(sharingStatus(sharing({ shared: true }), 'Dr Rao', 'Asha', after)).toBe(
      "Dr Rao could see Asha's DocNow lab reports, past consultations, medical files and vitals until Tue, 8 Dec. That access has ended.",
    );
  });

  it('shows the card only while it is on or can be switched on', () => {
    expect(showSharingCard(undefined)).toBe(false);
    expect(showSharingCard(sharing())).toBe(true);
    expect(showSharingCard(sharing({ canShare: false }))).toBe(false);
    expect(showSharingCard(sharing({ shared: true, canShare: false }))).toBe(true);
  });

  it('explains a closed record', () => {
    expect(closedMessage({ shared: false, reason: 'NOT_SHARED', until: '2026-12-08T06:30:00.000Z' })).toContain('has not shared');
    expect(closedMessage({ shared: false, reason: 'ENDED', until: '2026-12-08T06:30:00.000Z' })).toBe('Access to this health record ended on Tue, 8 Dec.');
    expect(closedMessage({ shared: false, reason: 'NOT_ACTIVE', until: '2026-12-08T06:30:00.000Z' })).toContain('once the consultation is paid');
  });
});

describe('vault files', () => {
  it('labels sizes and names', () => {
    expect(sizeLabel(200)).toBe('1 KB');
    expect(sizeLabel(250 * 1024)).toBe('250 KB');
    expect(sizeLabel(3.25 * 1024 * 1024)).toBe('3.3 MB');
    expect(pickedName('scan.jpg', 'image/jpeg', 1)).toBe('scan.jpg');
    expect(pickedName(null, 'image/png', 3)).toBe('medical-record-3.png');
    expect(pickedName(undefined, 'image/heic', 2)).toBe('medical-record-2.heic');
  });

  it('draws only the photo types the app can show', () => {
    expect(isInlineImage('image/jpeg')).toBe(true);
    expect(isInlineImage('image/heic')).toBe(false);
    expect(isInlineImage('application/pdf')).toBe(false);
  });
});

describe('doctor patients list', () => {
  it('says next for a booking to come, last for one gone', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    expect(visitLine({ visits: 1, lastVisitAt: '2026-12-03T05:00:00Z' }, now)).toBe('1 booking · next Thu, 3 Dec');
    expect(visitLine({ visits: 3, lastVisitAt: '2026-11-20T05:00:00Z' }, now)).toBe('3 bookings · last Fri, 20 Nov');
  });
});

describe('recordsOrder', () => {
  const at = (startsAt: string) => ({ startsAt });
  const NOW_MS = Date.parse('2026-12-06T00:00:00Z');

  it('lists past visits latest first, as Records found them out of order on a phone', () => {
    const list = [at('2026-11-05T10:30:00Z'), at('2026-11-25T05:30:00Z'), at('2026-11-14T05:00:00Z')];
    expect(recordsOrder(list, NOW_MS).map((b) => b.startsAt.slice(0, 10))).toEqual(['2026-11-25', '2026-11-14', '2026-11-05']);
  });

  it('puts upcoming visits on top, the soonest first', () => {
    const list = [at('2026-11-25T05:30:00Z'), at('2027-01-10T05:30:00Z'), at('2026-12-07T03:30:00Z'), at('2026-12-08T11:30:00Z')];
    expect(recordsOrder(list, NOW_MS).map((b) => b.startsAt.slice(0, 10))).toEqual(['2026-12-07', '2026-12-08', '2027-01-10', '2026-11-25']);
    expect(list[0].startsAt.slice(0, 10)).toBe('2026-11-25');
  });
});
