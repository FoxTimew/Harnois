"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ticketCommentSchema } from "@/lib/ticket-validation";
import { Button } from "@/components/ui/button";
import { ticketRequest, ticketFileAccept, uploadTicketFiles } from "./client";
export function TicketCommentForm({
  id,
  it,
  closed,
}: {
  id: string;
  it: boolean;
  closed: boolean;
}) {
  const router = useRouter(),
    [files, setFiles] = useState<File[]>([]),
    [saved, setSaved] = useState<string | null>(null),
    [error, setError] = useState("");
  const form = useForm<
    z.input<typeof ticketCommentSchema>,
    unknown,
    z.output<typeof ticketCommentSchema>
  >({
    resolver: zodResolver(ticketCommentSchema),
    defaultValues: { body: "", isInternal: closed },
  });
  return (
    <form
      className="space-y-4 rounded-2xl border bg-card p-5 sm:p-8"
      onSubmit={form.handleSubmit(async (data) => {
        setError("");
        try {
          const commentId =
            saved ??
            (await ticketRequest("/api/tickets/" + id + "/comments", data)).id;
          setSaved(commentId);
          const result = await uploadTicketFiles(
            "ticketComment",
            commentId,
            files,
          );
          setFiles(result.remaining);
          if (result.error) {
            setError("Commentaire enregistré. " + result.error);
            return;
          }
          form.reset({ body: "", isInternal: closed });
          setSaved(null);
          router.refresh();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Connexion interrompue.");
        }
      })}
    >
      <h2 className="text-lg font-semibold">
        {closed ? "Ajouter une note interne" : "Ajouter une réponse"}
      </h2>
      <fieldset
        disabled={form.formState.isSubmitting || !!saved}
        className="space-y-4"
      >
        {it && !closed && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...form.register("isInternal")} />
            Note interne — visible uniquement de l’équipe IT
          </label>
        )}
        <label className="block text-sm">
          Commentaire
          <textarea
            className="field mt-2 min-h-28"
            maxLength={10_000}
            {...form.register("body")}
            required
          />
        </label>
        <label className="block text-sm">
          Fichiers du commentaire
          <input
            className="field mt-2"
            type="file"
            multiple
            accept={ticketFileAccept}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Le commentaire et sa visibilité sont définitifs. Les fichiers d’une
          note interne restent réservés à l’équipe IT.
        </p>
      </fieldset>
      {form.formState.errors.body && (
        <p role="alert" className="text-danger">
          Un commentaire de 1 à 10 000 caractères est requis.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting
          ? "Enregistrement…"
          : saved
            ? "Réessayer les fichiers"
            : "Publier le commentaire"}
      </Button>
    </form>
  );
}
