// Pure amount validator. Owns VAL-01 (regex parse) and VAL-02 (MIN/MAX range).
// No DB, no Discord, no I/O — Phase 4 handlers reuse this for early-rejection
// of malformed amounts before any DB work or rate-limit consumption.

const AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;

export type AmountResult =
  | { ok: true; value: { amount_text: string } }
  | { ok: false; kind: 'invalid_amount' | 'out_of_range' };

export function validateAmount(
  text: string,
  minAmount: string,
  maxAmount: string,
): AmountResult {
  if (!AMOUNT_REGEX.test(text)) {
    return { ok: false, kind: 'invalid_amount' };
  }
  const value = Number(text);
  if (value < Number(minAmount) || value > Number(maxAmount)) {
    return { ok: false, kind: 'out_of_range' };
  }
  return { ok: true, value: { amount_text: text } };
}
