import { describe, it, expect } from 'vitest';
import { validateAmount } from '../../src/domain/amount.js';

describe('validateAmount', () => {
  // VAL-01: regex parse
  it('VAL-01: rejects "1,000" with kind invalid_amount', () => {
    expect(validateAmount('1,000', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'invalid_amount',
    });
  });

  it('VAL-01: rejects "1e3" with kind invalid_amount', () => {
    expect(validateAmount('1e3', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'invalid_amount',
    });
  });

  it('VAL-01: rejects "abc" with kind invalid_amount', () => {
    expect(validateAmount('abc', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'invalid_amount',
    });
  });

  it('VAL-01: rejects "" with kind invalid_amount', () => {
    expect(validateAmount('', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'invalid_amount',
    });
  });

  it('VAL-01: rejects "1.234" (3 decimals) with kind invalid_amount', () => {
    expect(validateAmount('1.234', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'invalid_amount',
    });
  });

  it('VAL-01: rejects leading dot ".5" with kind invalid_amount', () => {
    expect(validateAmount('.5', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'invalid_amount',
    });
  });

  it('VAL-01: accepts "100" (no decimals)', () => {
    const result = validateAmount('100', '1.00', '10000.00');
    expect(result).toEqual({ ok: true, value: { amount_text: '100' } });
  });

  it('VAL-01: accepts "100.5" (one decimal)', () => {
    const result = validateAmount('100.5', '1.00', '10000.00');
    expect(result).toEqual({ ok: true, value: { amount_text: '100.5' } });
  });

  it('VAL-01: accepts "100.50" (two decimals)', () => {
    const result = validateAmount('100.50', '1.00', '10000.00');
    expect(result).toEqual({ ok: true, value: { amount_text: '100.50' } });
  });

  // VAL-02: MIN/MAX range
  it('VAL-02: rejects "0.50" below MIN with kind out_of_range', () => {
    expect(validateAmount('0.50', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'out_of_range',
    });
  });

  it('VAL-02: rejects amount above MAX with kind out_of_range', () => {
    expect(validateAmount('10000.01', '1.00', '10000.00')).toEqual({
      ok: false,
      kind: 'out_of_range',
    });
  });

  it('VAL-02: accepts amount equal to MIN (inclusive boundary)', () => {
    expect(validateAmount('1.00', '1.00', '10000.00')).toEqual({
      ok: true,
      value: { amount_text: '1.00' },
    });
  });

  it('VAL-02: accepts amount equal to MAX (inclusive boundary)', () => {
    expect(validateAmount('10000.00', '1.00', '10000.00')).toEqual({
      ok: true,
      value: { amount_text: '10000.00' },
    });
  });

  it('VAL-02: rejects out_of_range distinctly from invalid_amount', () => {
    const r1 = validateAmount('0.50', '1.00', '10000.00');
    const r2 = validateAmount('abc', '1.00', '10000.00');
    expect(r1).toEqual({ ok: false, kind: 'out_of_range' });
    expect(r2).toEqual({ ok: false, kind: 'invalid_amount' });
  });

  it('returns amount_text verbatim on ok (no normalization)', () => {
    expect(validateAmount('100.00', '1.00', '10000.00')).toEqual({
      ok: true,
      value: { amount_text: '100.00' },
    });
  });
});
