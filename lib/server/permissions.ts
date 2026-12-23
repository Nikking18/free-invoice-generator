import {
  FREE_SEAT_ROLES,
  INVITABLE_ROLES,
  MAX_FREE_OBSERVER_SEATS,
  ORG_ROLES,
  PAID_SEAT_ROLES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  hasPermission,
  isFreeSeatRole,
  isInvitableRole,
  isOrgRole,
  isReadOnlyRole,
  type FreeSeatRole,
  type InvitableRole,
  type OrgRole,
  type PaidSeatRole,
  type PermissionAction,
} from '../roles';
import { ApiError } from './http';
import type { OrgContext } from './session';

export {
  FREE_SEAT_ROLES,
  INVITABLE_ROLES,
  MAX_FREE_OBSERVER_SEATS,
  ORG_ROLES,
  PAID_SEAT_ROLES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  hasPermission,
  isFreeSeatRole,
  isInvitableRole,
  isOrgRole,
  isReadOnlyRole,
  type FreeSeatRole,
  type InvitableRole,
  type OrgRole,
  type PaidSeatRole,
  type PermissionAction,
};

/**
 * Throws 403 ApiError when the caller's workspace role does not grant `action`.
 */
export function assertPermission(ctx: OrgContext, action: PermissionAction): void {
  if (!hasPermission(ctx.role, action)) {
    throw new ApiError(
      403,
      'forbidden',
      'Your workspace role does not allow this action.'
    );
  }
}
