"use client";
import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Upload, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  imageAccept,
  type AttachmentTarget,
} from "@/lib/attachment-validation";
import type { AttachmentDto } from "@/server/services/attachments";
export function AttachmentGallery({
  target,
  files,
  manage = false,
  title = "Pièces jointes",
}: {
  target: AttachmentTarget;
  files: AttachmentDto[];
  manage?: boolean;
  title?: string;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter(),
    logo = target.kind === "software",
    ticket = target.kind === "ticket" || target.kind === "ticketComment",
    images = target.kind === "software" || target.kind === "equipment";
  async function send(operation: () => Promise<Response>) {
    setBusy(true);
    setMessage("");
    try {
      const r = await operation();
      if (!r.ok) {
        const result = await r.json();
        setMessage(result.message ?? "L’opération a échoué.");
      } else router.refresh();
    } catch {
      setMessage("Connexion interrompue. Réessayez.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {ticket
              ? "PDF, JPEG, PNG ou WEBP · 10 Mo par fichier · quota commun au ticket : 20 fichiers / 100 Mo"
              : logo
                ? "Un logo · JPEG, PNG ou WEBP · 512 Ko maximum"
                : images
                  ? "5 photos maximum · JPEG, PNG ou WEBP · 10 Mo par photo"
                  : "10 fichiers maximum · PDF, JPEG, PNG ou WEBP · 10 Mo par fichier"}
          </p>
        </div>
        <span className="rounded-full bg-muted px-3 py-1 text-xs">
          {files.length}
          {ticket
            ? " fichier(s) visible(s)"
            : " / " + (logo ? 1 : images ? 5 : 10)}
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {files.map((file) => (
          <article
            key={file.id}
            className="min-w-0 overflow-hidden rounded-xl border"
          >
            <a
              href={`/api/attachments/${file.id}`}
              target="_blank"
              rel="noreferrer"
              className="block bg-muted/40"
            >
              {file.mimeType.startsWith("image/") ? (
                <Image
                  unoptimized
                  src={`/api/attachments/${file.id}`}
                  width={file.width ?? 800}
                  height={file.height ?? 600}
                  alt={file.fileName}
                  className="aspect-[4/3] w-full object-contain"
                />
              ) : (
                <div className="flex aspect-[4/3] items-center justify-center">
                  <FileText aria-hidden className="size-12 text-primary" />
                </div>
              )}
            </a>
            <div className="p-3">
              <a
                className="block truncate text-sm font-medium hover:underline"
                href={`/api/attachments/${file.id}`}
              >
                {file.fileName}
              </a>
              <p className="mt-1 text-xs text-muted-foreground">
                {Math.ceil(file.sizeBytes / 1000).toLocaleString("fr-FR")} Ko
                {file.mimeType === "application/pdf"
                  ? " · Télécharger le PDF"
                  : ""}
              </p>
              {manage && !ticket && (
                <Button
                  variant="ghost"
                  className="mt-2 text-danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Supprimer ce fichier ? Cette action est définitive.",
                      )
                    )
                      void send(() =>
                        fetch(`/api/attachments/${file.id}`, {
                          method: "DELETE",
                        }),
                      );
                  }}
                >
                  <Trash2 className="size-4" aria-hidden />
                  Supprimer
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
      {!files.length && (
        <p className="py-5 text-sm text-muted-foreground">
          {images ? "Aucune image ajoutée." : "Aucun fichier ajouté."}
        </p>
      )}
      {manage && (logo || files.length < (images ? 5 : 10)) && (
        <label className="mt-5 flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed bg-muted/20 p-5 text-center text-sm focus-within:ring-2 focus-within:ring-primary">
          <Upload className="size-5 text-primary" aria-hidden />
          <span>
            {busy
              ? "Envoi et vérification…"
              : logo && files.length
                ? "Remplacer le logo"
                : images
                  ? "Ajouter une photo"
                  : "Ajouter un fichier"}
          </span>
          <input
            aria-label={
              logo
                ? "Fichier du logo"
                : images
                  ? "Fichier photo"
                  : "Fichier joint"
            }
            type="file"
            disabled={busy}
            accept={images ? imageAccept : `application/pdf,${imageAccept}`}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file)
                void send(() =>
                  fetch(
                    `/api/attachments/upload/${target.kind}/${target.parentId}`,
                    {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/octet-stream",
                        "X-File-Name": encodeURIComponent(file.name),
                      },
                      body: file,
                    },
                  ),
                );
            }}
          />
        </label>
      )}
      {message && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-danger/10 p-3 text-sm text-danger"
        >
          {message}
        </p>
      )}
    </section>
  );
}
