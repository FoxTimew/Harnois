import { z } from "zod";
import { recordId } from "./admin-validation";
export const attachmentTargetSchema = z
  .object({
    kind: z.enum([
      "invoice",
      "equipment",
      "software",
      "ticket",
      "ticketComment",
    ]),
    parentId: recordId,
  })
  .strict();
export type AttachmentTarget = z.infer<typeof attachmentTargetSchema>;
export const imageAccept = "image/jpeg,image/png,image/webp";
export const maxFileBytes = 10_000_000;
export const maxLogoBytes = 512_000;
export const fileNameSchema = z.string().min(1).max(255);
export const fileMessages: Record<string, string> = {
  FILE_TOO_LARGE:
    "Fichier trop volumineux : 10 Mo maximum, ou 512 Ko pour un logo.",
  FILE_TYPE:
    "Format refusé. Utilisez un PDF, JPEG, PNG ou WEBP ; les photos et logos doivent être des images.",
  FILE_HEIC:
    "Photo HEIC refusée. Exportez-la en JPEG depuis Photos, ou choisissez le format JPEG dans les réglages de votre appareil.",
  IMAGE_INVALID:
    "Image illisible, animée ou supérieure à 40 mégapixels. Choisissez une image fixe JPEG, PNG ou WEBP.",
  UPLOAD_BUSY:
    "Deux envois sont déjà en traitement et la file est pleine. Réessayez dans quelques instants.",
  UPLOAD_TIMEOUT: "L’envoi ou le traitement a pris trop de temps. Réessayez.",
  ATTACHMENT_LIMIT:
    "Le nombre maximal de fichiers est atteint : 10 par facture ou 5 photos par équipement.",
  TICKET_ATTACHMENT_LIMIT:
    "Quota de fichiers du ticket atteint (20 fichiers ou 100 Mo au total).",
  STORAGE_UNAVAILABLE: "Le stockage est momentanément indisponible. Réessayez.",
  UPLOAD_EXPIRED: "L’envoi a expiré. Réessayez.",
};
