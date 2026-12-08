import "server-only";
import { z } from "zod";
import type { Prisma, ChecklistActionKey } from "@/generated/prisma/client";
import { subscriptionIndicators } from "@/lib/subscription-status";
import { todayInParis } from "@/lib/date-only";
export const evidenceSchema = z
  .object({
    ids: z.array(z.string()).optional(),
    invitationId: z.string().optional(),
    mailAccepted: z.boolean().optional(),
    queuedVersion: z.number().int().optional(),
    confirmOptional: z.boolean().optional(),
    at: z.iso.datetime().optional(),
  })
  .strict();
export type Evidence = z.infer<typeof evidenceSchema>;
export async function employeeActionState(
  db: Prisma.TransactionClient,
  employeeId: string,
  now = new Date(),
) {
  const assignments = await db.equipmentAssignment.findMany({
    where: { employeeId, returnedAt: null },
    select: {
      id: true,
      equipmentId: true,
      equipment: { select: { name: true, inventoryNumber: true } },
    },
  });
  const licenses = await db.license.findMany({
    where: { employeeId, revokedAt: null },
    select: {
      id: true,
      subscription: {
        select: {
          status: true,
          startDate: true,
          endDate: true,
          autoRenew: true,
          renewalDate: true,
          billingCycle: true,
          plan: { select: { software: { select: { name: true } } } },
        },
      },
    },
  });
  const accesses = await db.accountAccess.findMany({
    where: { employeeId, revokedAt: null },
    select: {
      id: true,
      account: {
        select: { status: true, software: { select: { name: true } } },
      },
    },
  });
  const user = await db.user.findUnique({
    where: { employeeId },
    select: {
      id: true,
      isActive: true,
      _count: { select: { sessions: true } },
    },
  });
  const invitations = await db.invitation.findMany({
    where: {
      employeeId,
      revokedAt: null,
      acceptedAt: null,
      expiresAt: { gt: now },
    },
    select: { id: true },
  });
  return {
    assignments,
    licenses: licenses.map((l) => ({
      id: l.id,
      software: l.subscription.plan.software.name,
      usable: subscriptionIndicators(l.subscription, todayInParis(now)).usable,
    })),
    accesses: accesses.map((a) => ({
      id: a.id,
      software: a.account.software.name,
      usable: a.account.status === "ACTIVE",
    })),
    user,
    invitationIds: invitations.map((i) => i.id),
  };
}
export type ActionState = Awaited<ReturnType<typeof employeeActionState>>;
export function evidenceFor(
  action: ChecklistActionKey,
  state: ActionState,
  previous: unknown,
): Evidence {
  const parsed = evidenceSchema.safeParse(previous);
  const evidence = parsed.success ? parsed.data : {};
  if (action === "INVITE_EMPLOYEE") return evidence;
  const ids =
    action === "ASSIGN_EQUIPMENT"
      ? state.assignments.map((a) => a.id)
      : action === "GRANT_LICENSES"
        ? state.licenses.filter((l) => l.usable).map((l) => l.id)
        : action === "GRANT_ACCOUNT_ACCESSES"
          ? state.accesses.filter((a) => a.usable).map((a) => a.id)
          : undefined;
  return { ...(ids ? { ids } : {}), at: new Date().toISOString() };
}
export function realActionState(
  action: ChecklistActionKey | null,
  evidenceInput: unknown,
  state: ActionState,
) {
  const p = evidenceSchema.safeParse(evidenceInput),
    evidence = p.success ? p.data : {};
  const selected = (ids: string[]) =>
    evidence.ids?.length
      ? evidence.ids.every((id) => ids.includes(id))
      : ids.length > 0;
  switch (action) {
    case "RETURN_ALL_EQUIPMENT":
      return {
        satisfied: state.assignments.length === 0,
        label: `${state.assignments.length} équipement(s) encore assigné(s)`,
      };
    case "REVOKE_ALL_LICENSES":
      return {
        satisfied: state.licenses.length === 0,
        label: `${state.licenses.length} licence(s) encore attribuée(s)`,
      };
    case "REVOKE_ALL_ACCESSES":
      return {
        satisfied: state.accesses.length === 0,
        label: `${state.accesses.length} accès encore ouvert(s)`,
      };
    case "DEACTIVATE_USER":
      return {
        satisfied:
          !state.user ||
          (!state.user.isActive && state.user._count.sessions === 0),
        label: !state.user
          ? "Aucun compte Harnois lié"
          : state.user.isActive
            ? "Compte Harnois actif"
            : `${state.user._count.sessions} session(s) restante(s) ; compte désactivé`,
      };
    case "INVITE_EMPLOYEE": {
      const ok = Boolean(
        state.user?.isActive ||
        (evidence.mailAccepted &&
          evidence.invitationId &&
          state.invitationIds.includes(evidence.invitationId)),
      );
      return {
        satisfied: ok,
        label: state.user?.isActive
          ? "Compte Harnois actif"
          : ok
            ? "Invitation valide ; envoi accepté"
            : evidence.invitationId &&
                state.invitationIds.includes(evidence.invitationId)
              ? "Envoi programmé ; en attente de confirmation du worker"
              : "Aucun compte actif ou envoi d’invitation valide confirmé",
      };
    }
    case "ASSIGN_EQUIPMENT":
      return {
        satisfied: selected(state.assignments.map((a) => a.id)),
        label: `${state.assignments.length} équipement(s) attribué(s)`,
      };
    case "GRANT_LICENSES":
      return {
        satisfied: selected(
          state.licenses.filter((l) => l.usable).map((l) => l.id),
        ),
        label: `${state.licenses.filter((l) => l.usable).length} licence(s) utilisable(s)`,
      };
    case "GRANT_ACCOUNT_ACCESSES":
      return {
        satisfied: selected(
          state.accesses.filter((a) => a.usable).map((a) => a.id),
        ),
        label: `${state.accesses.filter((a) => a.usable).length} accès utilisable(s)`,
      };
    default:
      return { satisfied: true, label: "Validation manuelle" };
  }
}
