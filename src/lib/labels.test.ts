import { describe, expect, it } from 'vitest';

import { humanize, roleLabel } from './labels';

describe('roleLabel', () => {
  it('reads each role as words', () => {
    expect(roleLabel('USER')).toBe('Patient');
    expect(roleLabel('DOCTOR')).toBe('Doctor');
    expect(roleLabel('SUPER_ADMIN')).toBe('DocNow team');
  });

  it('never shows an unknown or missing code', () => {
    expect(roleLabel('PATIENT')).toBe('Verified user');
    expect(roleLabel(undefined)).toBe('Verified user');
  });
});

describe('humanize', () => {
  it('turns a server code into a sentence-case phrase', () => {
    expect(humanize('PENDING_PAYMENT')).toBe('Pending payment');
    expect(humanize('Order Booked')).toBe('Order booked');
  });
});
