import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  privacyEmployeeSchema,
  privacyDownloadSchema,
} from "@/lib/privacy-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { collectPrivacy } from "@/server/privacy/collect";
import { reviewProof, reviewedProjection } from "@/server/privacy/review";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
export const privacyPermission = {
  action: "privacy:export",
  resource: { type: "privacy" as const },
};

export async function previewPrivacyExport(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const { employeeId } = privacyEmployeeSchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await serviceAccess(tx, actor, privacyPermission, true);
      const projection = await collectPrivacy(tx, employeeId);
      await writeAudit(tx, {
        userId: actor.userId,
        action: "PRIVACY_EXPORT_REVIEWED",
        entityType: "Employee",
        entityId: employeeId,
        changes: { reviewCount: projection.reviewItems.length },
      });
      return { ...projection, proof: reviewProof(projection, actor) };
    },
    { isolationLevel: "RepeatableRead", timeout: 30000 },
  );
}
export async function preparePrivacyDownload(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = privacyDownloadSchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await serviceAccess(tx, actor, privacyPermission, true);
      const source = await collectPrivacy(tx, data.employeeId);
      const projection = reviewedProjection(source, actor, data);
      let file = null;
      if (data.format === "attachment") {
        const selected = projection.sections
          .find((s) => s.key === "files")
          ?.records.find((r) => r.id === data.attachmentId);
        if (!selected || selected.fields["Copie autorisée"] !== true)
          throw new ServiceError("FORBIDDEN", 403);
        file = await tx.attachment.findUniqueOrThrow({
          where: { id: selected.id },
        });
      }
      await writeAudit(tx, {
        userId: actor.userId,
        action: "PRIVACY_EXPORTED",
        entityType: "Employee",
        entityId: data.employeeId,
        changes: {
          format: data.format,
          recordCount: projection.sections.reduce(
            (n, s) => n + s.records.length,
            0,
          ),
          exclusionCount: projection.exclusions.length,
        },
      });
      return { projection, file, format: data.format };
    },
    { isolationLevel: "RepeatableRead", timeout: 30000 },
  );
}
