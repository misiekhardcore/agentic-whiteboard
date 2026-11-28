/**
 * The three roles a membership can hold. A role is a property of one person's
 * membership in one organization, never of the person: the same person may be
 * an owner of their own organization and a member of somebody else's.
 */
export const ROLES = ["owner", "admin", "member"] as const;

export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
