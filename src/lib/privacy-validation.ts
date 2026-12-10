import { z } from "zod";
import { recordId } from "./admin-validation";

export const privacyEmployeeSchema = z
  .object({ employeeId: recordId })
  .strict();
export const privacyReviewSchema = z
  .object({
    employeeId: recordId,
    proof: z.string().max(2048),
    reviews: z
      .array(
        z
          .object({
            key: z.string().min(1).max(200),
            decision: z.enum(["include", "replace", "exclude"]),
            replacement: z.string().max(100_000).optional(),
            reason: z
              .enum(["third-party", "unrelated", "security", "other"])
              .optional(),
          })
          .strict(),
      )
      .max(50_000),
    confirmed: z.literal(true),
  })
  .strict();
export const privacyDownloadSchema = privacyReviewSchema
  .extend({
    format: z.enum(["json", "pdf", "attachment"]),
    attachmentId: recordId.optional(),
  })
  .strict();
export type PrivacyReview = z.infer<typeof privacyReviewSchema>;
export type PrivacyValue = string | number | boolean | null;
export type PrivacyRecord = {
  id: string;
  fields: Record<string, PrivacyValue>;
};
export type PrivacySection = {
  key: string;
  title: string;
  records: PrivacyRecord[];
};
export type PrivacyReviewItem = {
  key: string;
  section: string;
  recordId: string;
  field: string;
  value: string;
  kind: "text" | "file";
};
export type PrivacyProjection = {
  schemaVersion: 1;
  employeeId: string;
  sections: PrivacySection[];
  reviewItems: PrivacyReviewItem[];
};
export type PrivacyExport = Omit<PrivacyProjection, "reviewItems"> & {
  generatedAt: string;
  exclusions: { key: string; reason: string }[];
  notice: string;
};
export const exclusionLabels = {
  "third-party": "Données de tiers non nécessaires",
  unrelated: "Sans rapport avec la personne concernée",
  security: "Secret ou information de sécurité",
  other: "Autre motif examiné par l’administrateur",
};

export const retentionDecisionSchema = z
  .object({
    employeeId: recordId.optional(),
    scope: z.enum(["BUSINESS_ARCHIVE", "AUDIT", "NOTIFICATIONS"]),
    decision: z.enum(["RETAIN", "REFER_FOR_ERASURE", "RELEASE"]),
    reason: z.string().trim().min(15).max(2000),
    reviewDate: z.iso.date(),
    confirmed: z.literal(true),
  })
  .strict()
  .refine((v) => (v.scope === "BUSINESS_ARCHIVE") === Boolean(v.employeeId), {
    message:
      "Une archive concerne un employé ; les gels de purge sont globaux.",
  });

export function privacyError(code: string) {
  const messages: Record<string, string> = {
    PRIVACY_ARCHIVED:
      "Ce dossier est réservé à l’archive de confidentialité ADMIN et ne peut plus être modifié.",
    PRIVACY_ERASURE_BLOCKED:
      "Des conditions empêchent encore l’effacement. Actualisez l’aperçu.",
    PRIVACY_LEDGER_UNCONFIGURED:
      "Le registre et sa copie indépendante doivent être configurés avant l’effacement.",
    PRIVACY_STORAGE_PENDING:
      "La suppression des fichiers reste à vérifier. Le traitement reprendra automatiquement.",
    REAUTHENTICATION_REQUIRED:
      "Vérifiez à nouveau votre identité avant de continuer.",
    PRIVACY_STALE:
      "Le dossier a changé ou l’aperçu a expiré. Recommencez la revue.",
    PRIVACY_REVIEW_REQUIRED:
      "Chaque texte et fichier doit faire l’objet d’une décision explicite.",
    PRIVACY_EXPORT_TOO_LARGE:
      "Dossier trop volumineux pour cet export interactif. Aucune donnée n’a été tronquée. Contactez l’administrateur technique.",
    FORBIDDEN: "Cette opération est réservée aux administrateurs.",
  };
  return (
    messages[code] ?? "Opération impossible. Vérifiez les champs ou réessayez."
  );
}
