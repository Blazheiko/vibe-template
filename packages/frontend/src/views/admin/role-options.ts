import { ROLES, canAssignRole, isStaffRole, type Role } from 'shared/access'

// What the change-role dialog offers. The
// server decides; this only keeps the dialog from offering what it would refuse.

/** The locale key of the name of a role (`admin.roles.*`). */
export const roleLabelKey = (role: Role): string => `admin.roles.${role}`

/** The badge of a role in the admin lists — staff roles stand out. */
export const ROLE_TONES: Readonly<Record<Role, 'neutral' | 'accent' | 'warning'>> = {
    user: 'neutral',
    support_operator: 'accent',
    kb_editor: 'accent',
    user_admin: 'accent',
    admin: 'warning',
}

export interface RoleOption {
    role: Role
    /** The locale key of why it cannot be chosen, or null. */
    disabledReasonKey: string | null
}

export interface RoleTarget {
    id: string
    role: Role
    emailVerified: boolean
}

/** Whether the actor may change the role of this user at all (own role, delegation policy). */
export function canChangeRoleOf(
    actor: { id: string; role: Role | undefined },
    target: RoleTarget,
): boolean {
    const actorRole = actor.role
    if (actorRole === undefined || actor.id === target.id) return false
    return ROLES.some((role) => role !== target.role && canAssignRole(actorRole, target.role, role))
}

/** The roles the actor may give this user, the current one apart. */
export function roleOptionsFor(actorRole: Role, target: RoleTarget): RoleOption[] {
    return ROLES.filter(
        (role) => role !== target.role && canAssignRole(actorRole, target.role, role),
    ).map((role) => ({
        role,
        disabledReasonKey:
            isStaffRole(role) && !target.emailVerified
                ? 'admin.roleDialog.needsVerifiedEmail'
                : null,
    }))
}

/** The locale key of the text of a refused change, by the status and reason of the answer. */
export function roleChangeErrorKey(status: number, reason: string | undefined): string {
    if (status === 409 && reason === 'last_admin') return 'admin.roleDialog.errors.lastAdmin'
    if (status === 409 && reason === 'identity_unverified') {
        return 'admin.roleDialog.errors.identityUnverified'
    }
    // No staff account without a second factor.
    if (status === 409 && reason === 'mfa_not_enrolled') {
        return 'admin.roleDialog.errors.mfaNotEnrolled'
    }
    if (status === 404) return 'admin.roleDialog.errors.notFound'
    if (status === 403) return 'admin.roleDialog.errors.forbidden'
    if (status === 429) return 'admin.roleDialog.errors.tooMany'
    return 'admin.roleDialog.errors.generic'
}
