import { describe, it, expect } from 'vitest';
import { checkAccess } from '../../src/access/guard.js';

function makeMember(userId: string, roleNames: string[]) {
  const cache = new Map(roleNames.map((n, i) => [`role-${i}`, { name: n }]));
  Object.assign(cache, { some: (fn: (r: { name: string }) => boolean) => [...cache.values()].some(fn) });
  return { user: { id: userId }, roles: { cache } } as any;
}

describe('checkAccess', () => {
  it('allows when user is in allowlist (no role)', () => {
    const member = makeMember('111111111111111111', []);
    const result = checkAccess(member, 'cashier', ['111111111111111111']);
    expect(result).toEqual({ ok: true });
  });

  it('allows when member has role (not in allowlist)', () => {
    const member = makeMember('999999999999999999', ['cashier']);
    const result = checkAccess(member, 'cashier', []);
    expect(result).toEqual({ ok: true });
  });

  it('rejects when neither role nor allowlist match', () => {
    const member = makeMember('999999999999999999', ['cleaner']);
    const result = checkAccess(member, 'cashier', ['111111111111111111']);
    expect(result).toEqual({ ok: false, kind: 'not_authorized' });
  });

  it('allows when both role and allowlist match', () => {
    const member = makeMember('111111111111111111', ['cashier']);
    const result = checkAccess(member, 'cashier', ['111111111111111111']);
    expect(result).toEqual({ ok: true });
  });
});
