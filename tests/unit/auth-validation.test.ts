import { describe, expect, it } from 'vitest';

import { fieldErrors, loginSchema, registerSchema } from '@/lib/auth/validation';

describe('registerSchema', () => {
  const valid = {
    email: 'Madhur@Example.COM',
    displayName: '  Madhur  ',
    password: 'correct-horse-battery',
    confirmPassword: 'correct-horse-battery',
  };

  it('accepts a valid registration', () => {
    const result = registerSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it('lowercases the email so login is not case-sensitive', () => {
    const result = registerSchema.parse(valid);
    expect(result.email).toBe('madhur@example.com');
  });

  it('trims the display name', () => {
    expect(registerSchema.parse(valid).displayName).toBe('Madhur');
  });

  it('rejects a mismatched confirmation, on the confirm field', () => {
    const result = registerSchema.safeParse({ ...valid, confirmPassword: 'something-else-12' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).confirmPassword).toBe('Passwords do not match');
    }
  });

  it('rejects a password under 12 characters', () => {
    const result = registerSchema.safeParse({
      ...valid,
      password: 'short1!',
      confirmPassword: 'short1!',
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrors(result.error).password).toMatch(/12 characters/);
  });

  it('accepts a long passphrase with no symbols', () => {
    // Length beats composition rules. A passphrase must not be rejected.
    const result = registerSchema.safeParse({
      ...valid,
      password: 'the quiet river runs',
      confirmPassword: 'the quiet river runs',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a malformed email', () => {
    const result = registerSchema.safeParse({ ...valid, email: 'not-an-email' });
    expect(result.success).toBe(false);
  });

  it('rejects an empty display name', () => {
    const result = registerSchema.safeParse({ ...valid, displayName: '   ' });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrors(result.error).displayName).toBe('Name is required');
  });
});

describe('loginSchema', () => {
  it('normalises the email the same way registration does', () => {
    const parsed = loginSchema.parse({ email: ' MADHUR@example.com ', password: 'x' });
    expect(parsed.email).toBe('madhur@example.com');
  });

  it('does not impose the length rule on login', () => {
    // An account created before a rule change must still be able to sign in.
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'old' }).success).toBe(true);
  });

  it('rejects an empty password', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
  });
});

describe('fieldErrors', () => {
  it('keeps the first message per field', () => {
    const result = registerSchema.safeParse({
      email: 'bad',
      displayName: '',
      password: 'x',
      confirmPassword: 'y',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrors(result.error);
      expect(Object.keys(errors).sort()).toContain('email');
      expect(typeof errors.email).toBe('string');
    }
  });
});
