import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ServiceError } from "@/server/services/errors";
type Database = PrismaClient | Prisma.TransactionClient;
export async function assertEmployeeWritable(db: Database, ids: string[]) {
  if (
    ids.length &&
    (await db.employee.count({
      where: { id: { in: ids }, privacyState: { not: "NORMAL" } },
    }))
  )
    throw new ServiceError("PRIVACY_ARCHIVED", 409);
}
/** Ordinary routes never expose an erased dossier. ADMIN uses the explicit privacy archive/export. */
export async function assertEmployeeVisible(db: Database, id: string) {
  if (
    await db.employee.count({ where: { id, privacyState: { not: "NORMAL" } } })
  )
    throw new ServiceError("PRIVACY_ARCHIVED", 403);
}
export async function assertItemVisible(
  db: Database,
  kind: string,
  id: string,
) {
  if (await db.privacyOperationItem.count({ where: { kind, entityId: id } }))
    throw new ServiceError("PRIVACY_ARCHIVED", 403);
}
export function publicPerson<
  T extends { firstName: string; lastName: string; privacyState: string },
>(person: T): T {
  return person.privacyState === "NORMAL"
    ? person
    : {
        ...person,
        firstName: "Dossier",
        lastName: "effacé",
        ...(Object.hasOwn(person, "email") ? { email: "" } : {}),
      };
}
