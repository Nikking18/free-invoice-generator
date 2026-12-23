export const ORG_ROLES = [
  'owner',
  'admin',
  'accountant',
  'approver',
  'member',
  'viewer',
] as const;

export type OrgRole = (typeof ORG_ROLES)[number];

export const FREE_SEAT_ROLES = ['accountant', 'approver'] as const;
export type FreeSeatRole = (typeof FREE_SEAT_ROLES)[number];

/** Maximum combined active + pending free Accountant & Approver seats per Business org. */
export const MAX_FREE_OBSERVER_SEATS = 5;

export const PAID_SEAT_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type PaidSeatRole = (typeof PAID_SEAT_ROLES)[number];

export const INVITABLE_ROLES = [
  'admin',
  'accountant',
  'approver',
  'member',
  'viewer',
] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export type PermissionAction =
  | 'workspace:read'
  | 'invoice:read'
  | 'invoice:write_draft'
  | 'invoice:send'
  | 'invoice:delete_own_draft'
  | 'invoice:privileged_state'
  | 'invoice:void'
  | 'invoice:approve'
  | 'client:read'
  | 'client:write'
  | 'item:read'
  | 'item:write'
  | 'tax_rate:read'
  | 'tax_rate:write'
  | 'audit:read'
  | 'profile:write'
  | 'migration:import'
  | 'team:manage'
  | 'team:manage_admin'
  | 'billing:manage';

const ALL_PERMISSIONS: readonly PermissionAction[] = [
  'workspace:read',
  'invoice:read',
  'invoice:write_draft',
  'invoice:send',
  'invoice:delete_own_draft',
  'invoice:privileged_state',
  'invoice:void',
  'invoice:approve',
  'client:read',
  'client:write',
  'item:read',
  'item:write',
  'tax_rate:read',
  'tax_rate:write',
  'audit:read',
  'profile:write',
  'migration:import',
  'team:manage',
  'team:manage_admin',
  'billing:manage',
];

export const ROLE_PERMISSIONS: Readonly<Record<OrgRole, readonly PermissionAction[]>> = {
  owner: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS.filter(
    (p) => p !== 'billing:manage' && p !== 'team:manage_admin'
  ),
  accountant: [
    'workspace:read',
    'invoice:read',
    'invoice:write_draft',
    'invoice:send',
    'invoice:delete_own_draft',
    'invoice:privileged_state',
    'invoice:void',
    'client:read',
    'client:write',
    'item:read',
    'item:write',
    'tax_rate:read',
    'tax_rate:write',
    'audit:read',
  ],
  approver: [
    'workspace:read',
    'invoice:read',
    'invoice:approve',
    'client:read',
    'item:read',
    'tax_rate:read',
  ],
  member: [
    'workspace:read',
    'invoice:read',
    'invoice:write_draft',
    'invoice:send',
    'invoice:delete_own_draft',
    'client:read',
    'client:write',
    'item:read',
    'item:write',
    'tax_rate:read',
  ],
  viewer: [
    'workspace:read',
    'invoice:read',
    'client:read',
    'item:read',
    'tax_rate:read',
  ],
};

export const ROLE_LABELS: Readonly<Record<OrgRole, string>> = {
  owner: 'Owner',
  admin: 'Admin',
  accountant: 'Accountant (Free Seat)',
  approver: 'Approver (Free Seat)',
  member: 'Member',
  viewer: 'Viewer',
};

const PERMISSION_SETS: Readonly<Record<OrgRole, ReadonlySet<PermissionAction>>> = {
  owner: new Set(ROLE_PERMISSIONS.owner),
  admin: new Set(ROLE_PERMISSIONS.admin),
  accountant: new Set(ROLE_PERMISSIONS.accountant),
  approver: new Set(ROLE_PERMISSIONS.approver),
  member: new Set(ROLE_PERMISSIONS.member),
  viewer: new Set(ROLE_PERMISSIONS.viewer),
};

export function isOrgRole(role: string | null | undefined): role is OrgRole {
  return typeof role === 'string' && (ORG_ROLES as readonly string[]).includes(role);
}

export function isInvitableRole(role: string | null | undefined): role is InvitableRole {
  return (
    typeof role === 'string' && (INVITABLE_ROLES as readonly string[]).includes(role)
  );
}

export function hasPermission(
  role: OrgRole | string | null | undefined,
  action: PermissionAction
): boolean {
  if (!isOrgRole(role)) return false;
  return PERMISSION_SETS[role].has(action);
}

export function isFreeSeatRole(role: string | null | undefined): boolean {
  return (
    typeof role === 'string' && (FREE_SEAT_ROLES as readonly string[]).includes(role)
  );
}

export function isReadOnlyRole(role: string | null | undefined): boolean {
  return role === 'viewer' || role === 'approver';
}
