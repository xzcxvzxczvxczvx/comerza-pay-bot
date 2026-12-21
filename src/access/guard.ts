import type { GuildMember } from 'discord.js';

export type AccessResult = { ok: true } | { ok: false; kind: 'not_authorized' };

export function checkAccess(
  member: Pick<GuildMember, 'user' | 'roles'>,
  allowedRoleName: string,
  allowedUserIds: ReadonlyArray<string>,
): AccessResult {
  if (allowedUserIds.includes(member.user.id)) {
    return { ok: true };
  }
  // member.roles.cache is a discord.js Collection<string, Role> at runtime; in
  // tests it's a Map shimmed with .some (see tests/access/guard.test.ts helper).
  // Both expose .some((value) => boolean).
  const hasRole = member.roles.cache.some((r) => r.name === allowedRoleName);
  if (hasRole) {
    return { ok: true };
  }
  return { ok: false, kind: 'not_authorized' };
}
