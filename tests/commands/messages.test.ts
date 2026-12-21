import { describe, it, expect } from 'vitest';
import { USER_MESSAGES } from '../../src/commands/messages.js';

describe('USER_MESSAGES', () => {
  it('exports all 9 documented keys', () => {
    const keys = [
      'server_only',
      'not_authorized',
      'rate_limited',
      'invalid_amount',
      'out_of_range',
      'no_pending',
      'expired',
      'mismatched_amount',
      'comerza_error',
    ] as const;
    for (const key of keys) {
      expect(typeof USER_MESSAGES[key]).toBe('string');
      expect(USER_MESSAGES[key].length).toBeGreaterThan(0);
    }
  });

  it('values are distinct', () => {
    expect(new Set(Object.values(USER_MESSAGES)).size).toBe(9);
  });
});
